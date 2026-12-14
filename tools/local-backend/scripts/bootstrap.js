// pnpm bootstrap: everything the local backend needs that isn't in git. Safe to run again.
//   1. pnpm install here (Postgres binaries from npm `embedded-postgres`, `pg`)
//   2. PostgREST for this machine from its GitHub release, checked against a pinned SHA-256;
//      on macOS re-linked to the bundled libpq and signed ad hoc
//   3. an ES256 key pair for access tokens (keys/)
// (Not called `setup`: `pnpm setup` is a pnpm command of its own.)
import { execFileSync, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { TOOL_DIR, paths } from "./lib/config.js";
import { ensureKeys } from "./lib/jwt.js";
import { pgBin, postgresPackageDir, postgrestWorks } from "./lib/processes.js";

const POSTGREST_VERSION = "v16.7";
// Asset names and SHA-256 digests from https://api.github.com/repos/PostgREST/postgrest/releases/tags/v16.7
const POSTGREST_ASSETS = {
  "darwin-arm64": ["postgrest-v16.7-macos-aarch64.tar.xz", "23d0bb45006eb59249e4f44f0b01e648f4af882da282f58fc96301909fc1beef"],
  "darwin-x64": ["postgrest-v16.7-macos-x86-64.tar.xz", "a1a44f462c4687943ec1a7deba1326d473bf3725e46ad2345ecb5066e0444472"],
  "linux-arm64": ["postgrest-v16.7-linux-static-aarch64.tar.xz", "85f7c5aecd8b1af18813ba284c399ec9c73f8682044eac9e5d3d45896d262692"],
  "linux-x64": ["postgrest-v16.7-linux-static-x86-64.tar.xz", "c1c292f547fba55bf42f1328124d317f56116242382375ed069eee0d9216805e"],
};

const platform = `${process.platform}-${process.arch}`;
const step = (text) => console.log(`\n> ${text}`);

if (!POSTGREST_ASSETS[platform]) {
  console.error(`The local backend supports macOS and Linux on arm64 and x64, not ${platform}.`);
  process.exit(1);
}

// 1. Dependencies.
step("Installing dependencies (pnpm install)");
execFileSync("pnpm", ["install", "--frozen-lockfile"], { cwd: TOOL_DIR, stdio: "inherit" });

// The Postgres package ships its library symlinks as a list; pnpm may have skipped the install
// script that creates them. Re-running it is harmless.
const pgPackage = postgresPackageDir();
execFileSync(process.execPath, [path.join(pgPackage, "scripts", "hydrate-symlinks.js")], { stdio: "inherit" });
const pgVersion = spawnSync(pgBin("postgres"), ["--version"], { encoding: "utf8" });
if (pgVersion.status !== 0) throw new Error(`The bundled Postgres doesn't run: ${pgVersion.stderr}`);
console.log(pgVersion.stdout.trim());

// 2. PostgREST.
step(`PostgREST ${POSTGREST_VERSION}`);
const installed = fs.existsSync(paths.postgrest) ? postgrestWorks() : null;
if (installed === `PostgREST ${POSTGREST_VERSION.slice(1)}`) {
  console.log(`${installed} already in bin/`);
} else {
  await installPostgrest();
  console.log(`${postgrestWorks()} installed in bin/`);
}

// 3. Keys.
step("Signing keys");
console.log(ensureKeys() ? "Created keys/private.pem and keys/jwks.json" : "keys/ already exists (kept)");

// Website build.
if (!fs.existsSync(path.join(paths.dist, "server", "entry.mjs"))) {
  console.log(`\nNote: no website build in ${paths.dist}. Run \`pnpm build\` in the repository root before \`pnpm start\`.`);
}
console.log("\nDone. Next: pnpm db:reset, then pnpm start.");

async function installPostgrest() {
  const [asset, sha256] = POSTGREST_ASSETS[platform];
  const url = `https://github.com/PostgREST/postgrest/releases/download/${POSTGREST_VERSION}/${asset}`;
  fs.mkdirSync(paths.bin, { recursive: true });
  // A fresh, empty folder for the download; only the `postgrest` file is taken out of it.
  const work = fs.mkdtempSync(path.join(paths.bin, ".download-"));
  try {
    console.log(`Downloading ${url}`);
    const response = await fetch(url, { headers: { "user-agent": "settlr-local-backend" } });
    if (!response.ok) throw new Error(`Download failed: HTTP ${response.status}`);
    const archive = Buffer.from(await response.arrayBuffer());
    const digest = crypto.createHash("sha256").update(archive).digest("hex");
    if (digest !== sha256) throw new Error(`Checksum mismatch for ${asset}: expected ${sha256}, got ${digest}. Not installing it.`);
    console.log(`SHA-256 ok (${digest})`);
    const tarball = path.join(work, asset);
    fs.writeFileSync(tarball, archive);
    execFileSync("tar", ["-xJf", tarball, "-C", work, "postgrest"], { stdio: "inherit" });
    const binary = path.join(work, "postgrest");
    fs.chmodSync(binary, 0o755);
    if (process.platform === "darwin") relinkLibpq(binary);
    fs.renameSync(binary, paths.postgrest);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  if (!postgrestWorks()) throw new Error("PostgREST was installed but doesn't run. See the README's troubleshooting section.");
}

// The macOS build expects Homebrew's libpq (/opt/homebrew/opt/libpq/lib/libpq.5.dylib). Point it at
// the libpq bundled with the Postgres package instead, then sign it again (changing a binary breaks
// its signature, and macOS on Apple silicon won't run unsigned code). Needs the Xcode command line tools.
function relinkLibpq(binary) {
  const libraries = execFileSync("otool", ["-L", binary], { encoding: "utf8" });
  const current = libraries.split("\n").map((l) => l.trim().split(" ")[0]).find((l) => /\/libpq\.5\.dylib$/.test(l));
  if (!current) return; // linked statically: nothing to do
  const bundled = fs.realpathSync(path.join(pgPackage, "native", "lib", "libpq.5.dylib"));
  console.log(`Re-linking ${current} -> ${bundled}`);
  execFileSync("install_name_tool", ["-change", current, bundled, binary], { stdio: "inherit" });
  execFileSync("codesign", ["--force", "--sign", "-", binary], { stdio: "inherit" });
}

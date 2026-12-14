// Starting, stopping and checking the three background processes of one copy:
//   Postgres   (pg_ctl, data in <data>/postgres)
//   PostgREST  (bin/postgrest, pid in <data>/run)
//   backend    (serve.js: fake Supabase Auth + the Worker, pid in <data>/run)
// Logs go to <data>/logs. No `pg` import here: bootstrap.js uses this before dependencies exist.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";
import { AUTHENTICATOR, HOST, PG_DATABASE, PG_SUPERUSER, TOOL_DIR, paths, ports, urls } from "./config.js";
import { jwksJson } from "./jwt.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const logFile = (name) => path.join(paths.logs, `${name}.log`);
const pidFile = (name) => path.join(paths.run, `${name}.pid`);

let packageDir;
/** Folder of the bundled Postgres package for this machine (e.g. @embedded-postgres/darwin-arm64). */
export function postgresPackageDir() {
  if (packageDir) return packageDir;
  let main;
  try {
    main = createRequire(path.join(TOOL_DIR, "package.json")).resolve("embedded-postgres");
  } catch {
    throw new Error("Dependencies are missing. Run `pnpm bootstrap` in tools/local-backend first.");
  }
  // A dependency of embedded-postgres; its entry point is <package>/dist/index.js.
  const name = `@embedded-postgres/${process.platform}-${process.arch}`;
  try {
    packageDir = path.resolve(path.dirname(createRequire(main).resolve(name)), "..");
  } catch {
    throw new Error(`${name} isn't installed: this platform isn't supported (see README.md).`);
  }
  return packageDir;
}

export const pgBin = (tool) => path.join(postgresPackageDir(), "native", "bin", tool);

export function tail(file, lines = 25) {
  if (!fs.existsSync(file)) return "(no log)";
  return fs.readFileSync(file, "utf8").trimEnd().split("\n").slice(-lines).join("\n");
}

export function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: HOST, port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

async function waitFor(what, check, { timeout = 30_000, log } = {}) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    if (await check().catch(() => false)) return;
    await sleep(250);
  }
  throw new Error(`${what} didn't come up within ${timeout / 1000}s.${log ? `\nLast lines of ${log}:\n${tail(log)}` : ""}`);
}

async function assertPortFree(port, what, envName) {
  if (await isPortOpen(port)) {
    throw new Error(`Port ${port} (${what}) is already in use by another program. Stop it or pick another port with ${envName}=<port>.`);
  }
}

// ---------- pid files ----------

function readPid(name) {
  try {
    return Number(fs.readFileSync(pidFile(name), "utf8").trim()) || null;
  } catch {
    return null;
  }
}

/** The pid of a process we started, if it's still that process. */
function runningPid(name, marker) {
  const pid = readPid(name);
  if (!pid) return null;
  const command = spawnSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
  if (command && command.includes(marker)) return pid;
  fs.rmSync(pidFile(name), { force: true }); // stale: the process is gone or the pid was reused
  return null;
}

function spawnDetached(name, command, args, env = process.env) {
  fs.mkdirSync(paths.run, { recursive: true });
  fs.mkdirSync(paths.logs, { recursive: true });
  const out = fs.openSync(logFile(name), "a");
  fs.writeSync(out, `\n--- ${new Date().toISOString()} starting ${name}\n`);
  const child = spawn(command, args, { detached: true, stdio: ["ignore", out, out], env, cwd: TOOL_DIR });
  fs.closeSync(out);
  child.unref();
  fs.writeFileSync(pidFile(name), String(child.pid));
  return child;
}

async function stopPid(name, marker) {
  const pid = runningPid(name, marker);
  if (!pid) return false;
  process.kill(pid, "SIGTERM");
  const until = Date.now() + 10_000;
  while (Date.now() < until && runningPid(name, marker)) await sleep(100);
  if (runningPid(name, marker)) process.kill(pid, "SIGKILL");
  fs.rmSync(pidFile(name), { force: true });
  return true;
}

// ---------- Postgres ----------

export const postgres = {
  isInitialized: () => fs.existsSync(path.join(paths.pgdata, "PG_VERSION")),

  isRunning() {
    if (!postgres.isInitialized()) return false;
    return spawnSync(pgBin("pg_ctl"), ["status", "-D", paths.pgdata], { stdio: "ignore" }).status === 0;
  },

  /** Creates an empty cluster. Refuses to delete a folder that isn't a Postgres data folder. */
  init() {
    if (fs.existsSync(paths.pgdata)) {
      const entries = fs.readdirSync(paths.pgdata);
      if (entries.length && !entries.includes("PG_VERSION")) {
        throw new Error(`${paths.pgdata} exists and isn't a Postgres data folder; not deleting it.`);
      }
      fs.rmSync(paths.pgdata, { recursive: true, force: true });
    }
    fs.mkdirSync(paths.data, { recursive: true });
    execFileSync(pgBin("initdb"), ["-D", paths.pgdata, "-U", PG_SUPERUSER, "-A", "trust", "--locale=C", "--encoding=UTF8"], { stdio: "ignore" });
    // TCP on 127.0.0.1 only (no Unix socket), UTC like the hosted project, no fsync (throwaway data).
    fs.appendFileSync(
      path.join(paths.pgdata, "postgresql.conf"),
      ["", "# Settlr local backend", "listen_addresses = '127.0.0.1'", "unix_socket_directories = ''", "timezone = 'UTC'", "log_timezone = 'UTC'", "fsync = off", ""].join("\n"),
    );
  },

  async start() {
    if (!postgres.isInitialized()) throw new Error("No database yet. Run `pnpm db:reset` first.");
    if (postgres.isRunning()) return false;
    await assertPortFree(ports.postgres, "Postgres", "SETTLR_PG_PORT");
    fs.mkdirSync(paths.logs, { recursive: true });
    const result = spawnSync(
      pgBin("pg_ctl"),
      ["start", "-D", paths.pgdata, "-l", logFile("postgres"), "-o", `-p ${ports.postgres}`, "-w", "-t", "30"],
      { encoding: "utf8" },
    );
    if (result.status !== 0) throw new Error(`Postgres didn't start.\n${result.stderr}\nLast lines of ${logFile("postgres")}:\n${tail(logFile("postgres"))}`);
    return true;
  },

  stop() {
    if (!postgres.isRunning()) return false;
    execFileSync(pgBin("pg_ctl"), ["stop", "-D", paths.pgdata, "-m", "fast", "-w"], { stdio: "ignore" });
    return true;
  },
};

// ---------- PostgREST ----------

function writePostgrestConfig() {
  const file = path.join(paths.run, "postgrest.conf");
  const quote = (value) => JSON.stringify(value); // PostgREST config strings use double quotes and \-escapes
  const lines = [
    `db-uri = ${quote(`postgres://${AUTHENTICATOR.user}:${AUTHENTICATOR.password}@${HOST}:${ports.postgres}/${PG_DATABASE}`)}`,
    `db-schemas = "public"`,
    `db-anon-role = "anon"`,
    // The hosted project's API returns at most 1,000 rows per request.
    `db-max-rows = 1000`,
    // Same key set the fake Auth publishes, so PostgREST accepts its tokens like the hosted project does.
    `jwt-secret = ${quote(jwksJson())}`,
    `server-host = ${quote(HOST)}`,
    `server-port = ${ports.rest}`,
    `log-level = "error"`,
  ];
  fs.mkdirSync(paths.run, { recursive: true });
  fs.writeFileSync(file, lines.join("\n") + "\n");
  return file;
}

export function postgrestWorks() {
  const result = spawnSync(paths.postgrest, ["--version"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : null;
}

export const postgrest = {
  isRunning: () => Boolean(runningPid("postgrest", "postgrest")),

  async start() {
    if (postgrest.isRunning()) return false;
    if (!fs.existsSync(paths.postgrest) || !postgrestWorks()) throw new Error("PostgREST is missing or can't run. Run `pnpm bootstrap` again.");
    await assertPortFree(ports.rest, "PostgREST", "SETTLR_REST_PORT");
    spawnDetached("postgrest", paths.postgrest, [writePostgrestConfig()]);
    await waitFor("PostgREST", async () => (await fetch(`${urls.rest}/`)).status === 200, { log: logFile("postgrest") });
    return true;
  },

  stop: () => stopPid("postgrest", "postgrest"),
};

// ---------- fake Auth + Worker (serve.js) ----------

const SERVE = path.join(TOOL_DIR, "scripts", "serve.js");

export const backend = {
  isRunning: () => Boolean(runningPid("backend", SERVE)),

  async start() {
    if (backend.isRunning()) return false;
    await assertPortFree(ports.auth, "fake Supabase Auth", "SETTLR_AUTH_PORT");
    await assertPortFree(ports.worker, "Worker", "SETTLR_WORKER_PORT");
    const child = spawnDetached("backend", process.execPath, [SERVE]);
    let exited = false;
    child.once("exit", () => (exited = true));
    await waitFor(
      "The fake Auth and the Worker",
      async () => {
        if (exited) throw new Error("serve.js exited");
        const [auth, worker] = await Promise.all([fetch(`${urls.auth}/auth/v1/health`), fetch(`${urls.worker}/api/app/config`)]);
        return auth.status === 200 && worker.status === 200;
      },
      { timeout: 60_000, log: logFile("backend") },
    ).catch((error) => {
      if (exited) throw new Error(`serve.js stopped while starting. Last lines of ${logFile("backend")}:\n${tail(logFile("backend"))}`);
      throw error;
    });
    return true;
  },

  stop: () => stopPid("backend", SERVE),
};

/**
 * Starts what isn't running yet, in dependency order. If one fails, stops the ones this call started
 * (and leaves alone what was already running) before throwing.
 */
export async function startAll({ log = console.log } = {}) {
  const steps = [
    [postgres, `Postgres   started  ${HOST}:${ports.postgres}`],
    [postgrest, `PostgREST  started  ${urls.rest}`],
    [backend, `Auth+Worker started ${urls.auth} (fake Supabase), ${urls.worker} (Worker)`],
  ];
  const started = [];
  try {
    for (const [service, message] of steps) {
      if (await service.start()) {
        started.push(service);
        log(message);
      }
    }
  } catch (error) {
    for (const service of started.reverse()) await service.stop();
    throw error;
  }
}

/** Stops everything of this copy, in reverse order. */
export async function stopAll({ log = console.log } = {}) {
  if (await backend.stop()) log("Auth+Worker stopped");
  if (await postgrest.stop()) log("PostgREST  stopped");
  if (postgres.stop()) log("Postgres   stopped");
}

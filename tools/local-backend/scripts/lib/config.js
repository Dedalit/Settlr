// Paths, ports and fixed local values. Everything a second copy needs to differ (ports, data folder,
// Worker build) can be set through environment variables, so two copies can run side by side.
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** tools/local-backend */
export const TOOL_DIR = path.resolve(here, "../..");
/** Repository root (the website). */
export const REPO_DIR = path.resolve(TOOL_DIR, "../..");

function port(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(`${name} must be a port number, got "${raw}"`);
  return value;
}

export const ports = {
  postgres: port("SETTLR_PG_PORT", 54399),
  rest: port("SETTLR_REST_PORT", 54398),
  auth: port("SETTLR_AUTH_PORT", 54321),
  worker: port("SETTLR_WORKER_PORT", 8787),
};

export const HOST = "127.0.0.1";

const dataDir = path.resolve(process.env.SETTLR_DATA_DIR || path.join(TOOL_DIR, "data"));

export const paths = {
  /** Downloaded PostgREST (shared by all copies). */
  bin: path.join(TOOL_DIR, "bin"),
  postgrest: path.join(TOOL_DIR, "bin", "postgrest"),
  /** ES256 key pair for access tokens (shared by all copies). */
  keys: path.join(TOOL_DIR, "keys"),
  privateKey: path.join(TOOL_DIR, "keys", "private.pem"),
  jwks: path.join(TOOL_DIR, "keys", "jwks.json"),
  /** One copy's state: database files, pid files, generated config, logs. */
  data: dataDir,
  pgdata: path.join(dataDir, "postgres"),
  run: path.join(dataDir, "run"),
  logs: path.join(dataDir, "logs"),
  /** Built website (`pnpm build` at the repository root). */
  dist: path.resolve(process.env.SETTLR_DIST || path.join(REPO_DIR, "dist")),
  sql: path.join(TOOL_DIR, "sql"),
  migrations: path.join(REPO_DIR, "supabase", "migrations"),
  drafts: path.join(REPO_DIR, "supabase", "drafts"),
  pending: path.join(REPO_DIR, "supabase", "pending"),
};

/** Drafts that depend on each other, in the order AGENTS.md gives. Any other draft runs after these. */
export const DRAFT_ORDER = ["push.sql", "expenses_atomic.sql", "receipt_quota.sql", "account_deletion.sql", "settle_friend.sql"];

/** Placeholder secrets for the local Worker. They only unlock the fakes below, nothing real. */
export const WORKER_SECRETS = {
  SUPABASE_SECRET_KEY: "sb_secret_local",
  EXPO_ACCESS_TOKEN: "expo-local",
  ANTHROPIC_API_KEY: "sk-local",
};

/** Password of every seeded account, and the code every emailed one-time code is. */
export const PASSWORD = "Password123!";
export const EMAIL_CODE = "123456";

/** Postgres superuser (trust authentication, 127.0.0.1 only) and the role PostgREST signs in as. */
export const PG_SUPERUSER = "postgres";
export const PG_DATABASE = "postgres";
export const AUTHENTICATOR = { user: "authenticator", password: "local" };

export const urls = {
  rest: `http://${HOST}:${ports.rest}`,
  auth: `http://${HOST}:${ports.auth}`,
  worker: `http://${HOST}:${ports.worker}`,
};

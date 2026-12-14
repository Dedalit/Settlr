// pnpm status: what's running, where, and where the logs are.
import { HOST, paths, ports, urls } from "./lib/config.js";
import { backend, postgres, postgrest } from "./lib/processes.js";

const state = (running) => (running ? "running" : "stopped");
const rows = [
  ["Postgres", state(postgres.isRunning()), `${HOST}:${ports.postgres}`],
  ["PostgREST", state(postgrest.isRunning()), urls.rest],
  ["Fake Auth", state(backend.isRunning()), urls.auth],
  ["Worker", state(backend.isRunning()), urls.worker],
];
for (const [name, s, where] of rows) console.log(`${name.padEnd(10)} ${s.padEnd(8)} ${where}`);
console.log(`\nData: ${paths.data}${postgres.isInitialized() ? "" : " (no database yet: pnpm db:reset)"}\nLogs: ${paths.logs}`);

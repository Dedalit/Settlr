// The long-running part of `pnpm start` (started in the background, logs to <data>/logs/backend.log):
//   http://127.0.0.1:<SETTLR_AUTH_PORT>    fake Supabase for the app (Auth + /rest/v1)
//   http://127.0.0.1:<SETTLR_WORKER_PORT>  the built Worker (website and /api), using the same fakes
// and the Worker's cron (push sweeper) on its schedule, like on Cloudflare.
import http from "node:http";
import { HOST, ports } from "./lib/config.js";
import { pool } from "./lib/db.js";
import { createSupabase } from "./lib/supabase.js";
import { startWorker } from "./lib/worker.js";

const log = (line) => console.log(`${new Date().toISOString()} ${line}`);

const db = pool();
const supabase = createSupabase({ db, log, onRestError: (e) => log(`PostgREST: ${e}`) });

const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    const request = new Request(`http://${HOST}:${ports.auth}${req.url}`, {
      method: req.method,
      headers,
      body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
    });
    const response = await supabase(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    log(`error: ${error.stack ?? error}`);
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ message: String(error.message ?? error) }));
  }
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(ports.auth, HOST, resolve);
});
log(`fake Supabase on http://${HOST}:${ports.auth}`);

const worker = await startWorker({ supabase, port: ports.worker, log: (line) => log(`worker: ${line}`) });
log(`Worker on ${worker.origin}`);

// Cloudflare runs the cron on its schedule; here every 5 minutes (the only schedule the Worker has).
const cron = setInterval(() => {
  worker.scheduled().then(
    () => log("cron: push sweeper ran"),
    (error) => log(`cron failed: ${error.stack ?? error}`),
  );
}, 5 * 60_000);

async function shutdown(signal) {
  log(`${signal}: stopping`);
  clearInterval(cron);
  server.close();
  await worker.mf.dispose().catch(() => {});
  await db.end().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

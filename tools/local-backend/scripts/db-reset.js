// pnpm db:reset [--no-drafts] [--with-pending]
// Builds the database from scratch, then loads the demo data:
//   sql/schema.sql                 the hosted project's base schema (before supabase/migrations/)
//   supabase/migrations/*.sql      in filename order
//   supabase/drafts/*.sql          DRAFT_ORDER first, then any others by name (skip: --no-drafts)
//   supabase/pending/*.sql         only with --with-pending
//   sql/local.sql                  the sign-up trigger
// Stops this copy first if it's running, and starts it again afterwards.
import fs from "node:fs";
import path from "node:path";
import { DRAFT_ORDER, REPO_DIR, paths } from "./lib/config.js";
import { applySqlFile, withClient } from "./lib/db.js";
import { backend, postgres, postgrest, startAll, stopAll } from "./lib/processes.js";
import { demoSeed } from "./lib/seed.js";

const args = new Set(process.argv.slice(2));
const sqlFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort() : []);

function plan() {
  const files = [path.join(paths.sql, "schema.sql")];
  files.push(...sqlFiles(paths.migrations).map((f) => path.join(paths.migrations, f)));
  if (!args.has("--no-drafts")) {
    const drafts = sqlFiles(paths.drafts);
    const ordered = [...DRAFT_ORDER.filter((f) => drafts.includes(f)), ...drafts.filter((f) => !DRAFT_ORDER.includes(f))];
    files.push(...ordered.map((f) => path.join(paths.drafts, f)));
  }
  if (args.has("--with-pending")) files.push(...sqlFiles(paths.pending).map((f) => path.join(paths.pending, f)));
  files.push(path.join(paths.sql, "local.sql"));
  return files;
}

const wasRunning = backend.isRunning() || postgrest.isRunning() || postgres.isRunning();
if (wasRunning) await stopAll();

console.log(`Creating a new database in ${paths.pgdata}`);
postgres.init();
await postgres.start();
try {
  await withClient(async (client) => {
    for (const file of plan()) {
      await applySqlFile(client, file);
      console.log(`  applied ${path.relative(REPO_DIR, file)}`);
    }
    const counts = await demoSeed(client);
    console.log(`Demo data: ${JSON.stringify(counts)}`);
  });
} catch (error) {
  postgres.stop();
  console.error(`\n${error.message}`);
  process.exit(1);
}

if (wasRunning) {
  await startAll();
} else {
  postgres.stop();
  console.log("Done. Start the backend with `pnpm start`.");
}

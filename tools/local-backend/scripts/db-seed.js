// pnpm db:seed: replaces all data with the demo data (keeps the schema). Postgres must be running.
import { ports } from "./lib/config.js";
import { withClient } from "./lib/db.js";
import { postgres } from "./lib/processes.js";
import { demoSeed } from "./lib/seed.js";

if (!postgres.isRunning()) {
  console.error(`Postgres isn't running on port ${ports.postgres}. Run \`pnpm start\` first.`);
  process.exit(1);
}
const counts = await withClient(demoSeed);
console.log(`Demo data loaded: ${JSON.stringify(counts)}`);

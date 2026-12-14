// pnpm stop: stops everything `pnpm start` started (for this SETTLR_DATA_DIR).
import { stopAll } from "./lib/processes.js";

let stopped = false;
await stopAll({
  log: (line) => {
    stopped = true;
    console.log(line);
  },
});
if (!stopped) console.log("Nothing was running.");

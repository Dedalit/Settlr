// Worker entry (wrangler.jsonc `main`). Requests go to Astro exactly as with the adapter's default
// entry; the cron trigger (wrangler.jsonc `triggers.crons`, every 5 minutes) sends push notifications
// that are still waiting: retries, and ones whose request ended before they went out.
//
// Locally: `pnpm dev`, then `curl "http://localhost:4321/cdn-cgi/local/scheduled"`.
import astro from "@astrojs/cloudflare/entrypoints/server";
import { deliverPendingPushes } from "./lib/push";

export default {
  ...astro,
  async scheduled() {
    const summary = await deliverPendingPushes();
    if (summary.claimed > 0) console.log("Push sweep:", JSON.stringify(summary));
  },
};

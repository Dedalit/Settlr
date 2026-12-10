export const prerender = false;

import type { APIRoute } from "astro";
// @ts-ignore -- provided by the Workers runtime; its types only exist once `wrangler types` is run.
import { env } from "cloudflare:workers";
import { getApiSession } from "@/lib/database";
import { handleReceiptScan, receiptScanError, type RateLimiter } from "@/lib/receipts";

// ANTHROPIC_API_KEY is a Worker secret (`wrangler secret put ANTHROPIC_API_KEY`, `.dev.vars` locally);
// RECEIPT_SCAN_RATE_LIMITER is the Rate Limiting binding in wrangler.jsonc (5 per minute per user).
interface ScanBindings {
  ANTHROPIC_API_KEY?: string;
  RECEIPT_SCAN_RATE_LIMITER?: RateLimiter;
}

// Reads a receipt photo and returns a prefill for the expense form. See src/lib/receipts.ts for the
// request and response types. Nothing is stored except one count per scan for the daily quota.
export const POST: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return receiptScanError(401, "unauthorized");
  const { supabase, user } = session;
  const bindings = env as unknown as ScanBindings;

  return handleReceiptScan(request, {
    apiKey: bindings.ANTHROPIC_API_KEY,
    rateLimiter: bindings.RECEIPT_SCAN_RATE_LIMITER,
    userKey: user.id,
    // Daily quota (supabase/drafts/receipt_quota.sql): records the scan, false when over the limit.
    claimScan: async () => {
      const { data, error } = await supabase.rpc("claim_receipt_scan");
      if (error) throw new Error(`claim_receipt_scan failed (${error.code ?? "no code"})`);
      return data === true;
    },
  });
};

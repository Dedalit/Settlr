import { createClient, type SupabaseClient } from "@supabase/supabase-js";
// @ts-ignore -- provided by the Workers runtime; its types (@cloudflare/workers-types) aren't installed.
import { env } from "cloudflare:workers";

// A Supabase client with the secret key. It skips row level security, so it's only for server jobs
// that act for nobody in particular, like sending push notifications. Never put it in `locals`,
// never use it to answer a request, never import it from a React island.
//
// The key is a Worker secret (`wrangler secret put SUPABASE_SECRET_KEY`; `.dev.vars` locally), read at
// runtime. Don't read it through import.meta.env: that is filled at build time from the git-tracked .env.

interface AdminEnv {
  SUPABASE_SECRET_KEY?: string;
}

let cached: { key: string; client: SupabaseClient } | null = null;

// Returns null when the secret isn't set, so callers can skip their work quietly.
export function getAdminClient(): SupabaseClient | null {
  const key = (env as unknown as AdminEnv | undefined)?.SUPABASE_SECRET_KEY?.trim();
  // The same project the rest of the app talks to. The URL is public.
  const url = import.meta.env.PUBLIC_SUPABASE_URL;
  if (!key || !url) return null;
  if (key.startsWith("sb_publishable_")) {
    console.error("SUPABASE_SECRET_KEY holds the publishable key; push notifications are disabled");
    return null;
  }
  if (cached?.key !== key) {
    cached = {
      key,
      client: createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      }),
    };
  }
  return cached.client;
}

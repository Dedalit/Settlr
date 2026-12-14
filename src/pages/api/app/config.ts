export const prerender = false;

import type { APIRoute } from "astro";
import { MINIMUM_APP_VERSION } from "@/lib/app-version";
import { json } from "@/lib/http";

// Public: the app reads this before signing in.
export const GET: APIRoute = () =>
  json({ minimumVersion: MINIMUM_APP_VERSION }, { headers: { "Cache-Control": "no-store" } });

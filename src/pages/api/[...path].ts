export const prerender = false;

import type { APIRoute } from "astro";
import { jsonError } from "@/lib/http";

// Any /api/* path without its own file: a JSON error like every other endpoint, instead of the
// website's 404 page. Astro prefers the specific routes, so this only answers unknown ones.
export const ALL: APIRoute = () => jsonError(404, "not_found", "This API endpoint doesn't exist.");

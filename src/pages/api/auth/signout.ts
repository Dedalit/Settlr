export const prerender = false;

import type { APIRoute } from "astro";
import { createClient } from "../../../lib/supabase";
import { jsonError } from "../../../lib/http";

// POST only, so a link or an image on another site can't sign anyone out
// (Astro's origin check also rejects cross-site form posts).
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const supabase = createClient({ request, cookies });

  // "local" ends only this browser's session; the user stays signed in on the app and other browsers.
  // The cookies are cleared even if Supabase can't be reached.
  await supabase.auth.signOut({ scope: "local" });

  // Cookie names from an older version of the sign-in code.
  cookies.delete("sb-access-token", { path: "/" });
  cookies.delete("sb-refresh-token", { path: "/" });

  // 303 so the browser follows with a GET.
  return redirect("/auth/signin", 303);
};

export const GET: APIRoute = () => jsonError(405, "method_not_allowed", "Use POST to sign out.", { Allow: "POST" });

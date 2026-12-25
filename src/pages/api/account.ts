export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, getApiSession } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";

// Deleting the account needs a sign-in from the last 10 minutes; delete_my_account() checks the same.
const RECENT_SIGN_IN_SECONDS = 10 * 60;

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const result = await supabase
    .from("users")
    .select("id, full_name, username, avatar_url")
    .eq("id", me)
    .maybeSingle();
  const user = dataOrThrow("account", result);

  if (!user) {
    return jsonError(404, "not_found", "Not found");
  }

  return json({
    success: true,
    user: {
      id: user.id,
      full_name: user.full_name,
      username: user.username,
      email: session.user.email || "",
      phone: session.user.user_metadata?.phone || null,
      avatar_url: user.avatar_url,
    },
  });
};

// Only users.full_name changes: it is the name the app shows. The copy in the login's metadata is left
// as it was, because updating it needs a stored session, which requests from the app don't have.
export const PATCH: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) {
    return jsonError(400, "validation_failed", "Name is required");
  }

  // Selecting the row back shows whether it was really changed: a row blocked by a policy is skipped
  // without an error.
  const { data: updated, error } = await supabase.from("users").update({ full_name: name }).eq("id", me).select("id");

  if (error) {
    return jsonError(500, "server_error", error.message);
  }
  if (!updated?.length) {
    return jsonError(500, "server_error", "Couldn't update your name");
  }

  return json({ success: true });
};

// Deletes the signed-in account: the profile is anonymised and the login removed, in one database
// transaction (delete_my_account()). Shared expenses and settlements stay for the other people.
export const DELETE: APIRoute = async ({ request, cookies, locals }) => {
  const session = await getApiSession(locals);
  if (!session) {
    return jsonError(401, "unauthorized", "You're signed out or your session has expired. Sign in again.");
  }
  const { supabase, user } = session;

  const reauthenticate = () =>
    jsonError(403, "reauthentication_required", "For your security, sign in again to delete your account.");

  // The newest time the person proved who they are. Refreshing a token keeps these times.
  const signedInAt = Math.max(0, ...user.amr.map((entry) => entry.timestamp));
  if (signedInAt < Date.now() / 1000 - RECENT_SIGN_IN_SECONDS) return reauthenticate();

  const { error } = await supabase.rpc("delete_my_account");
  if (error) {
    // The database repeats the check; its clock decides if the sign-in expired in between.
    if (error.code === "42501" && error.hint === "reauthentication_required") return reauthenticate();
    console.error("delete_my_account failed", error.code, error.message);
    return jsonError(500, "delete_failed", "We couldn't delete your account. Please try again.");
  }

  // The web signs in with cookies; the app sends its own token and clears its session itself.
  if (request.headers.get("Authorization") === null) {
    // The login no longer exists, so only the local session is removed.
    const { error: signOutError } = await supabase.auth.signOut({ scope: "local" });
    if (signOutError) {
      // Remove the session cookies directly (the session is stored in sb-<project>-auth-token, split
      // into .0, .1, … when large).
      for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
        const name = part.split("=")[0].trim();
        if (/^sb-.+-auth-token(\.\d+)?$/.test(name)) cookies.delete(name, { path: "/" });
      }
    }
  }

  return json({ success: true });
};

export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";
import { isExpoPushToken, isPushPlatform } from "@/lib/push";

// The app registers its Expo push token after the user allows notifications, and removes it before
// signing out. A token registered by another account moves to the caller (the phone switched accounts).

async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

// POST { token, platform: "ios" | "android" }
export const POST: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();

  const body = await readBody(request);
  if (!body) return invalidJson();
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!isExpoPushToken(token)) return jsonError(400, "validation_failed", "Invalid push token");
  if (!isPushPlatform(body.platform)) return jsonError(400, "validation_failed", "Platform must be ios or android");

  const { error } = await session.supabase.rpc("register_push_token", { p_token: token, p_platform: body.platform });
  if (error) {
    console.error("register_push_token failed:", error.message);
    return jsonError(500, "server_error", "Could not turn on notifications for this device");
  }
  return json({ success: true });
};

// DELETE { token }. Succeeds when the token is already gone or belongs to someone else.
export const DELETE: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();

  const body = await readBody(request);
  if (!body) return invalidJson();
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!isExpoPushToken(token)) return jsonError(400, "validation_failed", "Invalid push token");

  const { error } = await session.supabase.rpc("unregister_push_token", { p_token: token });
  if (error) {
    console.error("unregister_push_token failed:", error.message);
    return jsonError(500, "server_error", "Could not turn off notifications for this device");
  }
  return json({ success: true });
};

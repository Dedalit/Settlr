export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, getApiSession } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";
import { sendPushesInBackground } from "@/lib/push";

export const POST: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  const target = Number(body?.userId);
  if (!Number.isSafeInteger(target) || target === me) {
    return jsonError(400, "validation_failed", "Invalid user");
  }

  const targetUser = dataOrThrow("user", await supabase.from("users").select("id").eq("id", target).maybeSingle());
  if (!targetUser) {
    return jsonError(404, "not_found", "User not found");
  }

  const existingResult = await supabase
    .from("friendships")
    .select("id")
    .or(`and(user_id_1.eq.${me},user_id_2.eq.${target}),and(user_id_1.eq.${target},user_id_2.eq.${me})`)
    .limit(1)
    .maybeSingle();

  if (dataOrThrow("friendship", existingResult)) {
    return jsonError(400, "request_exists", "A request already exists with this user");
  }

  const { data: friendship, error } = await supabase
    .from("friendships")
    .insert({ user_id_1: me, user_id_2: target, status: "pending" })
    .select("id")
    .single();

  if (error || !friendship) {
    return jsonError(500, "server_error", error?.message || "Could not send the request");
  }

  await supabase.rpc("create_notification", {
    recipient_id: target,
    actor_id: me,
    notif_type: "friend_request",
    notif_payload: {},
  });
  sendPushesInBackground(locals);

  return json({ success: true, friendshipId: friendship.id });
};

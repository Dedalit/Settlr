export const prerender = false;

import type { APIRoute } from "astro";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dataOrThrow, getApiSession } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";
import { sendPushesInBackground } from "@/lib/push";

// The id is always a friendship id. (It used to fall back to "the friendship with the user whose id
// this is", so a friendship id the caller couldn't see could hit a different friendship.)
async function findFriendship(supabase: SupabaseClient, rawId: string) {
  const id = Number(rawId);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const result = await supabase
    .from("friendships")
    .select("id, user_id_1, user_id_2, status")
    .eq("id", id)
    .maybeSingle();
  return dataOrThrow("friendship", result);
}

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const friendship = await findFriendship(supabase, params.id ?? "");
  if (!friendship || friendship.user_id_2 !== me || friendship.status !== "pending") {
    return jsonError(404, "not_found", "Request not found");
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  if (body?.action === "accept") {
    const { error } = await supabase.from("friendships").update({ status: "accepted" }).eq("id", friendship.id);
    if (error) return jsonError(500, "server_error", error.message);
    await supabase.rpc("create_notification", {
      recipient_id: friendship.user_id_1,
      actor_id: me,
      notif_type: "friend_request_accepted",
      notif_payload: {},
    });
    sendPushesInBackground(locals);
    return json({ success: true });
  }

  if (body?.action === "reject") {
    const { error } = await supabase.from("friendships").delete().eq("id", friendship.id);
    if (error) return jsonError(500, "server_error", error.message);
    return json({ success: true });
  }

  return jsonError(400, "validation_failed", "Invalid action");
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const friendship = await findFriendship(supabase, params.id ?? "");
  if (!friendship || (friendship.user_id_1 !== me && friendship.user_id_2 !== me)) {
    return jsonError(404, "not_found", "Friendship not found");
  }

  const { error } = await supabase.from("friendships").delete().eq("id", friendship.id);
  if (error) {
    return jsonError(500, "server_error", error.message);
  }

  return json({ success: true });
};

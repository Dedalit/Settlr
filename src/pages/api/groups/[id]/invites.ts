export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, getApiSession, isGroupMember, getUsersByIds } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";
import { sendPushesInBackground } from "@/lib/push";

// Pending invites for a specific group (used by the invite modal to exclude already-invited users)
export const GET: APIRoute = async ({ params, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const groupId = Number(params.id);
  if (!Number.isFinite(groupId)) {
    return jsonError(400, "validation_failed", "Invalid group");
  }
  if (!(await isGroupMember(supabase, groupId, me))) {
    return jsonError(403, "not_a_member", "You are not a member of this group");
  }

  const { data, error } = await supabase
    .from("group_invites")
    .select("id, invitee_id, created_at")
    .eq("group_id", groupId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error) {
    return jsonError(500, "server_error", error.message);
  }

  const users = await getUsersByIds(supabase, (data ?? []).map((i) => i.invitee_id));

  const invites = (data ?? []).map((i) => ({
    id: i.id,
    invitee_id: i.invitee_id,
    invitee_name: users.get(i.invitee_id)?.name ?? "User",
    created_at: i.created_at,
  }));

  return json({ invites });
};

export const POST: APIRoute = async ({ params, request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const groupId = Number(params.id);
  if (!Number.isFinite(groupId)) {
    return jsonError(400, "validation_failed", "Invalid group");
  }
  if (!(await isGroupMember(supabase, groupId, me))) {
    return jsonError(403, "not_a_member", "You are not a member of this group");
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  const inviteeId = Number(body?.userId);
  if (!Number.isSafeInteger(inviteeId) || inviteeId === me) {
    return jsonError(400, "validation_failed", "Invalid user");
  }

  const target = dataOrThrow(
    "invited user",
    await supabase.from("users").select("id").eq("id", inviteeId).maybeSingle()
  );
  if (!target) {
    return jsonError(404, "not_found", "User not found");
  }

  const friendshipResult = await supabase
    .from("friendships")
    .select("id")
    .or(`and(user_id_1.eq.${me},user_id_2.eq.${inviteeId}),and(user_id_1.eq.${inviteeId},user_id_2.eq.${me})`)
    .eq("status", "accepted")
    .limit(1)
    .maybeSingle();
  if (!dataOrThrow("friendship", friendshipResult)) {
    return jsonError(400, "not_friends", "You can only invite your friends");
  }

  const memberResult = await supabase
    .from("group_members")
    .select("id")
    .eq("group_id", groupId)
    .eq("user_id", inviteeId)
    .limit(1)
    .maybeSingle();
  if (dataOrThrow("membership", memberResult)) {
    return jsonError(400, "already_member", "This user is already in the group");
  }

  const inviteResult = await supabase
    .from("group_invites")
    .select("id")
    .eq("group_id", groupId)
    .eq("invitee_id", inviteeId)
    .eq("status", "pending")
    .limit(1)
    .maybeSingle();
  if (dataOrThrow("pending invite", inviteResult)) {
    return jsonError(400, "invite_pending", "An invite is already pending for this user");
  }

  const groupRow = dataOrThrow(
    "group",
    await supabase.from("groups").select("group_name").eq("id", groupId).maybeSingle()
  );

  const { data: invite, error } = await supabase
    .from("group_invites")
    .insert({ group_id: groupId, inviter_id: me, invitee_id: inviteeId, status: "pending" })
    .select("id")
    .single();

  if (error || !invite) {
    return jsonError(500, "server_error", error?.message || "Could not send the invite");
  }

  await supabase.rpc("create_notification", {
    recipient_id: inviteeId,
    actor_id: me,
    notif_type: "group_invite",
    notif_payload: { group_id: groupId, group_name: groupRow?.group_name ?? "" },
  });
  sendPushesInBackground(locals);

  return json({ success: true, inviteId: invite.id });
};

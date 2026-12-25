export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, getApiSession, logActivity } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";
import { sendPushesInBackground } from "@/lib/push";

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const inviteId = Number(params.id);
  if (!Number.isSafeInteger(inviteId)) {
    return jsonError(400, "validation_failed", "Invalid invite");
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  const inviteResult = await supabase
    .from("group_invites")
    .select("id, group_id, inviter_id, invitee_id, status")
    .eq("id", inviteId)
    .maybeSingle();
  const invite = dataOrThrow("invite", inviteResult);

  if (!invite || invite.status !== "pending" || invite.invitee_id !== me) {
    return jsonError(404, "not_found", "Invite not found");
  }

  if (body?.action === "accept") {
    const groupRow = dataOrThrow(
      "group",
      await supabase.from("groups").select("group_name").eq("id", invite.group_id).maybeSingle()
    );

    const { error: memberError } = await supabase
      .from("group_members")
      .insert({ user_id: me, group_id: invite.group_id });
    if (memberError) {
      return jsonError(500, "server_error", memberError.message);
    }

    await supabase.from("group_invites").update({ status: "accepted" }).eq("id", inviteId);
    await logActivity(supabase, me, "member_joined", invite.group_id, {});
    await supabase.rpc("create_notification", {
      recipient_id: invite.inviter_id,
      actor_id: me,
      notif_type: "group_invite_accepted",
      notif_payload: { group_id: invite.group_id, group_name: groupRow?.group_name ?? "" },
    });
    sendPushesInBackground(locals);

    return json({ success: true });
  }

  if (body?.action === "decline") {
    const { error } = await supabase.from("group_invites").update({ status: "declined" }).eq("id", inviteId);
    if (error) {
      return jsonError(500, "server_error", error.message);
    }
    return json({ success: true });
  }

  return jsonError(400, "validation_failed", "Invalid action");
};

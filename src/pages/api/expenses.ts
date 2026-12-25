export const prerender = false;

import type { APIRoute } from "astro";
import {
  displayName,
  getApiSession,
  isGroupMember,
  getGroupMemberIds,
  findDirectGroup,
  getUserName,
  logActivity,
} from "@/lib/database";
import { invalidClientId, invalidJson, json, jsonError, parseClientId, unauthorized } from "@/lib/http";
import { sendPushesInBackground } from "@/lib/push";
import { hashCents, hashId, hashText, isSameRequest, requestHash } from "@/lib/request-hash";

const alreadySavedDifferently = () =>
  jsonError(409, "client_id_conflict", "An earlier version of this expense was already saved. These changes weren't.");

// Everything in the request that ends up in the expense; who comes first in the splits doesn't matter.
function expenseHash(body: any): Promise<string> {
  const splits: any[] = Array.isArray(body?.splits) ? body.splits : [];
  return requestHash([
    hashId(body?.groupId),
    hashId(body?.friendId),
    hashText(body?.description),
    hashCents(body?.amount),
    hashId(body?.paidByUserId),
    splits.map((s) => [Number(s?.userId), hashCents(s?.amount)]).sort(([a], [b]) => a - b),
    hashText(body?.category),
    hashText(body?.imgUrl),
  ]);
}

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

  // A retry of a request that already created its expense gets the same answer, checked before
  // anything else: the group or its members may have changed since. If the request was changed in
  // between, the person has to know that the first version is what was saved.
  const clientId = parseClientId(body?.clientId);
  if (clientId === null) return invalidClientId();
  const hash = clientId ? await expenseHash(body) : null;
  if (clientId && hash) {
    const { data: existing } = await supabase
      .from("expenses")
      .select("id, request_hash")
      .eq("created_by", me)
      .eq("client_id", clientId)
      .maybeSingle();
    if (existing) {
      return isSameRequest(existing.request_hash, hash)
        ? json({ success: true, expenseId: existing.id })
        : alreadySavedDifferently();
    }
  }

  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const amount = Number(body?.amount);
  const paidByUserId = Number(body?.paidByUserId);
  const splitsRaw = Array.isArray(body?.splits) ? body.splits : [];

  if (!description || !Number.isFinite(amount) || amount <= 0) {
    return jsonError(400, "validation_failed", "A title and a positive amount are required");
  }
  if (!Number.isFinite(paidByUserId)) {
    return jsonError(400, "validation_failed", "Missing payer");
  }

  const splits = splitsRaw
    .map((s: any) => ({ userId: Number(s?.userId), amount: Number(s?.amount) }))
    .filter((s: { userId: number; amount: number }) => Number.isFinite(s.userId) && Number.isFinite(s.amount) && s.userId > 0);

  const splitSum = Math.round(splits.reduce((acc: number, s: { amount: number }) => acc + s.amount, 0) * 100) / 100;
  if (splits.length === 0) {
    return jsonError(400, "validation_failed", "Select at least one person to split with");
  }
  if (Math.abs(splitSum - Math.round(amount * 100) / 100) > 0.01) {
    return jsonError(400, "validation_failed", "Split amounts must add up to the total");
  }

  let groupId = Number(body?.groupId);
  if (body?.friendId) {
    const friendId = Number(body.friendId);
    if (!Number.isFinite(friendId)) {
      return jsonError(400, "validation_failed", "Invalid friend");
    }
    if (!Number.isFinite(groupId)) {
      const directGroupId = await findDirectGroup(supabase, me, friendId);
      if (directGroupId) {
        groupId = directGroupId;
      } else {
        const { data: friendRow } = await supabase.from("users").select("full_name, username").eq("id", friendId).single();
        const friendName = displayName(friendRow, "Friend");
        const myName = await getUserName(supabase, me);
        const { data: newGroup } = await supabase
          .from("groups")
          .insert({ group_name: `${friendName} & ${myName}`, type: "other", created_by: me })
          .select("id")
          .single();
        if (!newGroup) {
          return jsonError(500, "server_error", "Could not create group");
        }
        groupId = newGroup.id;
        await supabase.from("group_members").insert([{ user_id: me, group_id: groupId }, { user_id: friendId, group_id: groupId }]);
        await logActivity(supabase, me, "group_created", groupId, {});
      }
    }
  }

  if (!Number.isFinite(groupId) || groupId <= 0) {
    return jsonError(400, "validation_failed", "Missing group");
  }
  if (!(await isGroupMember(supabase, groupId, me))) {
    return jsonError(403, "not_a_member", "You are not a member of this group");
  }

  const memberIds = await getGroupMemberIds(supabase, groupId);
  if (!memberIds.includes(paidByUserId)) {
    return jsonError(400, "validation_failed", "The payer must be a group member");
  }
  for (const s of splits) {
    if (!memberIds.includes(s.userId)) {
      return jsonError(400, "validation_failed", "Every participant must be a group member");
    }
  }

  // The expense, its payer and its splits are saved in one transaction (supabase/migrations/20261214133019_expenses_atomic.sql),
  // so a failure can't leave an expense without splits. With a clientId that was already used, the
  // function returns that expense instead (`created` false), e.g. when two retries race.
  const { data: result, error } = await supabase
    .rpc("create_expense", {
      p_group_id: groupId,
      p_description: description,
      p_amount: amount,
      p_paid_by: paidByUserId,
      p_splits: splits.map((s: { userId: number; amount: number }) => ({ user_id: s.userId, amount: s.amount })),
      p_category: typeof body?.category === "string" && body.category ? body.category : null,
      p_img_url: typeof body?.imgUrl === "string" && body.imgUrl ? body.imgUrl : null,
      p_client_id: clientId ?? null,
      p_request_hash: hash,
    })
    .single<{ expense_id: number; created: boolean; request_hash: string | null }>();

  if (error || !result) {
    if (error?.code === "23505" && clientId) return alreadySavedDifferently();
    return jsonError(500, "server_error", error?.message || "Could not create expense");
  }

  if (!result.created && hash && !isSameRequest(result.request_hash, hash)) return alreadySavedDifferently();

  const expenseId = result.expense_id;
  if (result.created) {
    await logActivity(supabase, me, "expense_added", groupId, { description, amount, expense_id: expenseId });
    // The other participants' notifications were created by the database with the splits.
    sendPushesInBackground(locals);
  }

  return json({ success: true, expenseId });
};

export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession } from "@/lib/database";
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

// 1.5 or 1e30 is nobody's id, but the database can't read it as one: 0 is nobody's either.
const dbId = (id: number) => (Number.isSafeInteger(id) ? id : 0);

// The expense to save, as arguments for add_expense(), or what is wrong with the request.
function parseExpense(body: any): { problem: string } | { expense: Record<string, unknown> } {
  const description = typeof body?.description === "string" ? body.description.trim() : "";
  const amount = Number(body?.amount);
  const paidByUserId = Number(body?.paidByUserId);
  const splitsRaw = Array.isArray(body?.splits) ? body.splits : [];

  if (!description || !Number.isFinite(amount) || amount <= 0) {
    return { problem: "A title and a positive amount are required" };
  }
  if (!Number.isFinite(paidByUserId)) {
    return { problem: "Missing payer" };
  }

  const splits: { userId: number; amount: number }[] = splitsRaw
    .map((s: any) => ({ userId: Number(s?.userId), amount: Number(s?.amount) }))
    .filter((s: { userId: number; amount: number }) => Number.isFinite(s.userId) && Number.isFinite(s.amount) && s.userId > 0);

  const splitSum = Math.round(splits.reduce((acc, s) => acc + s.amount, 0) * 100) / 100;
  if (splits.length === 0) {
    return { problem: "Select at least one person to split with" };
  }
  if (Math.abs(splitSum - Math.round(amount * 100) / 100) > 0.01) {
    return { problem: "Split amounts must add up to the total" };
  }

  const groupId = Number(body?.groupId);
  const friendId = body?.friendId ? Number(body.friendId) : null;
  if (friendId !== null && !Number.isFinite(friendId)) {
    return { problem: "Invalid friend" };
  }
  // The friend only matters without a group.
  const withFriend = friendId !== null && !Number.isFinite(groupId);
  if (!withFriend && (!Number.isFinite(groupId) || groupId <= 0)) {
    return { problem: "Missing group" };
  }

  return {
    expense: {
      p_group_id: withFriend ? null : dbId(groupId),
      p_friend_id: withFriend ? dbId(friendId) : null,
      p_description: description,
      p_amount: amount,
      p_paid_by: dbId(paidByUserId),
      p_splits: splits.map((s) => ({ user_id: dbId(s.userId), amount: s.amount })),
      p_category: typeof body?.category === "string" && body.category ? body.category : null,
      p_img_url: typeof body?.imgUrl === "string" && body.imgUrl ? body.imgUrl : null,
    },
  };
}

interface AddExpenseResult {
  refused: string | null;
  expense_id: number;
  created: boolean;
  request_hash: string | null;
}

export const POST: APIRoute = async ({ request, locals }) => {
  const { supabase } = locals;
  if (!supabase) return unauthorized();

  let body: any;
  try {
    body = await request.json();
  } catch {
    return (await getApiSession(locals)) ? invalidJson() : unauthorized();
  }

  const clientId = parseClientId(body?.clientId);
  if (clientId === null) return (await getApiSession(locals)) ? invalidClientId() : unauthorized();
  const hash = clientId ? await expenseHash(body) : null;
  const parsed = parseExpense(body);

  // One call for everything, in one transaction (supabase/migrations/20261225174954_add_expense.sql): finding or making the
  // direct group, the membership checks, the expense and its activity entry.
  // A retry of a request that already created its expense gets the same answer, checked before
  // anything else: the group or its members may have changed since. That's why a request with a problem
  // is sent too, without the expense. If the request was changed in between, the person has to know that
  // the first version is what was saved.
  const { data: result, error, status } = await supabase
    .rpc("add_expense", {
      p_client_id: clientId ?? null,
      p_request_hash: hash,
      ...("expense" in parsed ? parsed.expense : {}),
    })
    .single<AddExpenseResult>();

  if (error || !result) {
    if (status === 401) return unauthorized();
    if (error?.code === "23505" && clientId) return alreadySavedDifferently();
    return jsonError(500, "server_error", error?.message || "Could not create expense");
  }

  switch (result.refused) {
    case null:
      break;
    case "unauthorized":
      return unauthorized();
    case "invalid_request":
      return jsonError(400, "validation_failed", "problem" in parsed ? parsed.problem : "Invalid expense");
    case "not_a_member":
      return jsonError(403, "not_a_member", "You are not a member of this group");
    case "payer_not_member":
      return jsonError(400, "validation_failed", "The payer must be a group member");
    case "participant_not_member":
      return jsonError(400, "validation_failed", "Every participant must be a group member");
    default:
      return jsonError(500, "server_error", result.refused);
  }

  if (!result.created && hash && !isSameRequest(result.request_hash, hash)) return alreadySavedDifferently();

  // The other participants' notifications were created by the database with the splits.
  if (result.created) sendPushesInBackground(locals);

  return json({ success: true, expenseId: result.expense_id });
};

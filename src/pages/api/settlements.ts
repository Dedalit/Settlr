export const prerender = false;

import type { APIRoute } from "astro";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getApiSession, isGroupMember, getFriendBalances, getUserName, logActivity } from "@/lib/database";
import { invalidClientId, invalidJson, json, jsonError, parseClientId, unauthorized } from "@/lib/http";

// The settlement this person already recorded with this clientId, if any. `created_by` is filled in
// by the database (supabase/drafts/expenses_atomic.sql), never by the request.
async function findByClientId(supabase: SupabaseClient, me: number, clientId: string): Promise<number | null> {
  const { data } = await supabase
    .from("settlements")
    .select("id")
    .eq("created_by", me)
    .eq("client_id", clientId)
    .maybeSingle();
  return data?.id ?? null;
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

  // A retry of a request that already went through gets the same answer. Checked first: after the
  // first request the balance is settled, so the checks below would now refuse it.
  const clientId = parseClientId(body?.clientId);
  if (clientId === null) return invalidClientId();
  if (clientId) {
    const existingId = await findByClientId(supabase, me, clientId);
    if (existingId !== null) return json({ success: true, settlementId: existingId });
  }

  const otherId = Number(body?.payeeId);
  const amount = Number(body?.amount);
  const groupId = body?.groupId ? Number(body.groupId) : null;

  if (!Number.isFinite(otherId) || otherId === me) {
    return jsonError(400, "validation_failed", "Invalid recipient");
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    return jsonError(400, "validation_failed", "A positive amount is required");
  }
  if (groupId !== null && (!Number.isFinite(groupId) || !(await isGroupMember(supabase, groupId, me)))) {
    return jsonError(403, "not_a_member", "You are not a member of this group");
  }

  // An id that isn't a whole number matches nobody, and Postgres would reject it with an error.
  const balances = Number.isSafeInteger(otherId)
    ? await getFriendBalances(supabase, { friendId: otherId, groupId: groupId ?? undefined })
    : [];
  const pairwise = balances[0]?.balance ?? 0;
  if (Math.abs(pairwise) < 0.01) {
    return jsonError(400, "already_settled", "You're already settled up with this person.");
  }

  const amountToSettle = Math.min(amount, Math.abs(pairwise));
  // positive pairwise => the other person owes me, so they pay me
  const payerId = pairwise > 0 ? otherId : me;
  const payeeId = pairwise > 0 ? me : otherId;

  const { data: settlement, error } = await supabase
    .from("settlements")
    .insert({
      group_id: groupId,
      payer_id: payerId,
      payee_id: payeeId,
      amount: amountToSettle,
      note: typeof body?.note === "string" && body.note ? body.note : null,
      // Only sent when there is one, so the web works whether or not the column exists yet.
      ...(clientId ? { client_id: clientId } : {}),
    })
    .select("id")
    .single();

  if (error || !settlement) {
    // Two retries at the same time: the other one recorded it first. Depending on timing this one
    // fails on the unique index or on the balance check, so look for the row rather than the error.
    if (clientId) {
      const existingId = await findByClientId(supabase, me, clientId);
      if (existingId !== null) return json({ success: true, settlementId: existingId });
    }
    return jsonError(500, "server_error", error?.message || "Could not create settlement");
  }

  const myName = await getUserName(supabase, me);
  const otherName = await getUserName(supabase, otherId);
  await logActivity(supabase, me, "settlement", groupId, {
    amount: amountToSettle,
    payer_id: payerId,
    payee_id: payeeId,
    payer_name: payerId === me ? myName : otherName,
    payee_name: payeeId === me ? myName : otherName,
  });

  return json({ success: true, settlementId: settlement.id });
};

export const prerender = false;

import type { APIRoute } from "astro";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dataOrThrow, displayName, getApiSession, isGroupMember, getUserName, logActivities } from "@/lib/database";
import { invalidClientId, invalidJson, json, jsonError, parseClientId, unauthorized } from "@/lib/http";
import { hashCents, hashId, hashText, isSameRequest, requestHash } from "@/lib/request-hash";

interface SettlementRow {
  id: number;
  group_id: number | null;
  payer_id: number;
  payee_id: number;
  amount: number;
}

interface RecordedPayment {
  rows: SettlementRow[];
  requestHash: string | null;
}

// The settlements of the payment this person already recorded with this clientId, or none. Only the
// first one carries the clientId; the others were written in the same transaction, so they have the
// same author, people and created_at (see record_settlement() in supabase/migrations/20261214133031_settle_friend.sql).
async function findByClientId(supabase: SupabaseClient, me: number, clientId: string): Promise<RecordedPayment | null> {
  const firstResult = await supabase
    .from("settlements")
    .select("created_at, payer_id, payee_id, request_hash")
    .eq("created_by", me)
    .eq("client_id", clientId)
    .maybeSingle();
  const first = dataOrThrow("payment lookup", firstResult);
  if (!first) return null;
  const people = [first.payer_id, first.payee_id];
  const result = await supabase
    .from("settlements")
    .select("id, group_id, payer_id, payee_id, amount")
    .eq("created_by", me)
    .eq("created_at", first.created_at)
    .in("payer_id", people)
    .in("payee_id", people)
    .order("id");
  const data = dataOrThrow("payment lookup", result);
  return data.length ? { rows: data, requestHash: first.request_hash } : null;
}

const recorded = (rows: SettlementRow[]) =>
  json({
    success: true,
    settlementId: rows[0].id,
    settlements: rows.map((r) => ({ id: r.id, groupId: r.group_id, amount: Number(r.amount), payerId: r.payer_id })),
  });

// The answer to a clientId that was used before: the first result for a retry, 409 for another payment.
const replay = (payment: RecordedPayment, hash: string) =>
  isSameRequest(payment.requestHash, hash)
    ? recorded(payment.rows)
    : jsonError(409, "client_id_conflict", "An earlier version of this payment was already recorded. These changes weren't.");

const alreadySettled = () => jsonError(400, "already_settled", "You're already settled up with this person.");

// Records a payment between the caller and another person, in one group (`groupId`) or towards
// everything between them. The second can write several settlements: one per group the debt is in.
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
  // first request the balance is settled, so the checks below would now refuse it. The hash is of the
  // amount that was asked for, so a payment that was capped or divided still recognises its retry.
  const clientId = parseClientId(body?.clientId);
  if (clientId === null) return invalidClientId();
  const hash = clientId
    ? await requestHash([hashId(body?.payeeId), hashCents(body?.amount), hashId(body?.groupId), hashText(body?.note)])
    : null;
  if (clientId && hash) {
    const existing = await findByClientId(supabase, me, clientId);
    if (existing) return replay(existing, hash);
  }

  const otherId = Number(body?.payeeId);
  const amount = Number(body?.amount);
  const groupId = body?.groupId ? Number(body.groupId) : null;

  if (!Number.isFinite(otherId) || otherId === me) {
    return jsonError(400, "validation_failed", "Invalid recipient");
  }
  // Amounts are recorded in whole cents, so less than half a cent is nothing.
  if (!Number.isFinite(amount) || Math.round(amount * 100) < 1) {
    return jsonError(400, "validation_failed", "A positive amount is required");
  }
  if (groupId !== null && (!Number.isFinite(groupId) || !(await isGroupMember(supabase, groupId, me)))) {
    return jsonError(403, "not_a_member", "You are not a member of this group");
  }
  // An id that isn't a whole number matches nobody, and Postgres would reject it with an error.
  if (!Number.isSafeInteger(otherId)) return alreadySettled();

  // Works out who pays whom, caps the amount at what's owed and writes the settlements, all in one
  // transaction. No rows: nothing is owed.
  const { data, error, status } = await supabase.rpc("record_settlement", {
    p_other_id: otherId,
    p_amount: amount,
    p_group_id: groupId,
    p_note: typeof body?.note === "string" && body.note ? body.note : null,
    p_client_id: clientId ?? null,
    p_request_hash: hash,
  });

  if (error) {
    // The clientId was used at the same moment for a payment with someone else: that one counts.
    if (clientId && hash) {
      const existing = await findByClientId(supabase, me, clientId);
      if (existing) return replay(existing, hash);
    }
    // No answer arrived (the connection dropped or took too long), so it may have been recorded.
    if (status === 0) {
      console.error("record_settlement got no answer:", error.message);
      return jsonError(
        500,
        "server_error",
        "We couldn't confirm this payment. Check whether your balance changed before you try again."
      );
    }
    return jsonError(500, "server_error", error.message || "Could not create settlement");
  }

  const result = (data ?? []) as (Omit<SettlementRow, "id"> & {
    settlement_id: number;
    created: boolean;
    request_hash: string | null;
  })[];
  if (result.length === 0) return alreadySettled();
  const rows = result.map(({ settlement_id, ...row }) => ({ ...row, id: settlement_id }));

  // `created` is false when a request with this clientId, sent at the same time, was recorded first.
  if (!result[0].created && hash) return replay({ rows, requestHash: result[0].request_hash }, hash);
  if (result[0].created) {
    // The payment is recorded, so a name that can't be read mustn't turn it into an error.
    const readName = (id: number) => getUserName(supabase, id).catch(() => displayName(null));
    const [myName, otherName] = await Promise.all([readName(me), readName(otherId)]);
    const nameOf = (id: number) => (id === me ? myName : otherName);
    // One entry per settlement, so the members of each group see the one in their group.
    await logActivities(
      supabase,
      me,
      "settlement",
      rows.map((r) => ({
        groupId: r.group_id,
        payload: {
          amount: Number(r.amount),
          payer_id: r.payer_id,
          payee_id: r.payee_id,
          payer_name: nameOf(r.payer_id),
          payee_name: nameOf(r.payee_id),
        },
      }))
    );
  }

  return recorded(rows);
};

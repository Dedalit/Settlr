export const prerender = false;

import type { APIRoute } from "astro";
import {
  dataOrThrow,
  getApiSession,
  isGroupMember,
  getGroupMemberIds,
  getUsersByIds,
  fetchGroupExpenses,
  fetchGroupSettlements,
  getGroupBalances,
  getGroupSummaries,
  logActivity,
} from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ params, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const groupId = Number(params.id);
  if (!Number.isFinite(groupId)) {
    return jsonError(400, "validation_failed", "Invalid group");
  }

  if (!(await isGroupMember(supabase, groupId, me))) {
    return jsonError(404, "not_found", "Not found");
  }

  const [groupResult, memberIds, expenses, settlementList, groupBalances, [summary]] = await Promise.all([
    supabase
      .from("groups")
      .select("id, group_name, image_url, type, created_at, created_by")
      .eq("id", groupId)
      .maybeSingle(),
    getGroupMemberIds(supabase, groupId),
    fetchGroupExpenses(supabase, groupId),
    fetchGroupSettlements(supabase, groupId),
    getGroupBalances(supabase, groupId),
    getGroupSummaries(supabase, groupId),
  ]);
  const groupRow = dataOrThrow("group", groupResult);
  if (!groupRow || !summary) {
    return jsonError(404, "not_found", "Not found");
  }

  const users = await getUsersByIds(supabase, memberIds);
  const balances = new Map(groupBalances.map((b) => [b.user_id, b]));

  const members = memberIds.map((id) => {
    const u = users.get(id);
    return {
      id,
      name: u?.name ?? "User",
      avatar: u?.avatar ?? null,
      balance: balances.get(id)?.balance ?? 0,
      balanceWithYou: id === me ? 0 : balances.get(id)?.balance_with_you ?? 0,
    };
  });

  const expenseList = expenses.map((e) => {
    const amount = Number(e.value_amout) || 0;
    const payer = (e.paid_by ?? [])[0];
    const payerUser = payer ? users.get(payer.user_id) : undefined;
    const splits = (e.expense_split ?? []).map((s) => ({
      user_id: s.user_id,
      name: users.get(s.user_id)?.name ?? "User",
      amount_owed: Number(s.amount_owed) || 0,
    }));
    const yourSplit = (e.expense_split ?? []).find((s) => s.user_id === me);
    const paidByYou = payer?.user_id === me;
    return {
      id: e.id,
      description: e.description,
      amount,
      category: e.category,
      img_url: e.img_url,
      created_at: e.created_at,
      paid_by: payer
        ? { id: payer.user_id, name: payerUser?.name ?? "User" }
        : { id: 0, name: "Unknown" },
      splits,
      yourShare: yourSplit ? Number(yourSplit.amount_owed) || 0 : paidByYou ? amount : 0,
      paidByYou,
    };
  });

  const settlements = settlementList.map((s) => ({
    id: s.id,
    created_at: s.created_at,
    payer: { id: s.payer_id, name: users.get(s.payer_id)?.name ?? "User" },
    payee: { id: s.payee_id, name: users.get(s.payee_id)?.name ?? "User" },
    amount: Number(s.amount) || 0,
    note: s.note,
  }));

  return json({
    group: {
      id: groupRow.id,
      name: groupRow.group_name,
      image_url: groupRow.image_url,
      type: groupRow.type,
      created_at: groupRow.created_at,
      created_by: groupRow.created_by,
      memberCount: memberIds.length,
      totalSpent: summary.total_spent,
      balance: summary.balance,
    },
    members,
    expenses: expenseList,
    settlements,
  });
};

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const groupId = Number(params.id);
  if (!Number.isFinite(groupId)) {
    return jsonError(400, "validation_failed", "Invalid group");
  }
  if (!(await isGroupMember(supabase, groupId, me))) {
    return jsonError(404, "not_found", "Not found");
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) {
    return jsonError(400, "validation_failed", "Group name is required");
  }

  const existing = dataOrThrow(
    "group",
    await supabase.from("groups").select("group_name").eq("id", groupId).maybeSingle()
  );
  if (!existing) {
    return jsonError(404, "not_found", "Not found");
  }

  const { error } = await supabase.from("groups").update({ group_name: name }).eq("id", groupId);
  if (error) {
    return jsonError(500, "server_error", error.message);
  }

  await logActivity(supabase, me, "group_renamed", groupId, { old: existing.group_name, new: name });

  return json({ success: true });
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const groupId = Number(params.id);
  if (!Number.isFinite(groupId)) {
    return jsonError(400, "validation_failed", "Invalid group");
  }
  if (!(await isGroupMember(supabase, groupId, me))) {
    return jsonError(404, "not_found", "Not found");
  }

  const [summary] = await getGroupSummaries(supabase, groupId);
  if (!summary) {
    return jsonError(404, "not_found", "Not found");
  }
  const { balance } = summary;
  if (Math.abs(balance) > 0.01) {
    return jsonError(
      400,
      "outstanding_balance",
      `You still have an outstanding balance of €${Math.abs(balance).toFixed(2)} in this group. Settle up before you can leave.`
    );
  }

  const { error } = await supabase
    .from("group_members")
    .delete()
    .eq("group_id", groupId)
    .eq("user_id", me);
  if (error) {
    return jsonError(500, "server_error", error.message);
  }

  // The database logs the departure (trigger group_members_log_departure): after leaving, the user is
  // no longer allowed to write to this group's activity.
  return json({ success: true });
};

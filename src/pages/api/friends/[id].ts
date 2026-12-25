export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, displayName, getApiSession, fetchUserExpenses, getFriendBalances, getUserName } from "@/lib/database";
import { json, jsonError, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ params, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const friendId = Number(params.id);
  if (!Number.isSafeInteger(friendId)) {
    return jsonError(400, "validation_failed", "Invalid friend");
  }

  const friendshipResult = await supabase
    .from("friendships")
    .select("id")
    .or(`and(user_id_1.eq.${me},user_id_2.eq.${friendId}),and(user_id_1.eq.${friendId},user_id_2.eq.${me})`)
    .eq("status", "accepted")
    .limit(1)
    .maybeSingle();
  const friendship = dataOrThrow("friendship", friendshipResult);

  if (!friendship) {
    return jsonError(404, "not_found", "Not found");
  }

  const friendResult = await supabase
    .from("users")
    .select("id, full_name, username, avatar_url")
    .eq("id", friendId)
    .maybeSingle();
  const friendRow = dataOrThrow("friend", friendResult);
  if (!friendRow) {
    return jsonError(404, "not_found", "Not found");
  }

  const [{ groupNames, expenses }, settlementResult, [friendBalance], myName] = await Promise.all([
    fetchUserExpenses(supabase, me),
    supabase
      .from("settlements")
      .select("id, created_at, group_id, payer_id, payee_id, amount")
      .or(`and(payer_id.eq.${me},payee_id.eq.${friendId}),and(payer_id.eq.${friendId},payee_id.eq.${me})`)
      .order("created_at", { ascending: false })
      // settlements of one payment have the same created_at
      .order("id"),
    getFriendBalances(supabase, { friendId }),
    getUserName(supabase, me),
  ]);

  const friend = {
    id: friendRow.id,
    name: displayName(friendRow),
    avatar: friendRow.avatar_url,
    username: friendRow.username,
    // Removing the friend deletes this friendship (DELETE /api/friendships/:friendship_id).
    friendship_id: friendship.id,
    balance: friendBalance?.balance ?? 0,
  };

  const involvedExpenses = expenses.filter((e) => {
    const paid = (e.paid_by ?? []).map((p) => p.user_id);
    const split = (e.expense_split ?? []).map((s) => s.user_id);
    return paid.includes(friendId) || split.includes(friendId);
  });

  const transactions: any[] = [];

  for (const e of involvedExpenses) {
    const paidBy = (e.paid_by ?? [])[0];
    const splits = e.expense_split ?? [];
    const group = groupNames.get(e.group_id) ?? "";
    const total = Number(e.value_amout) || 0;
    const category = e.category ?? null;

    if (paidBy?.user_id === me) {
      const theirShare = splits.find((s) => s.user_id === friendId);
      const share = theirShare ? Number(theirShare.amount_owed) || 0 : 0;
      transactions.push({
        id: `e-${e.id}`,
        kind: "expense",
        group,
        description: `${e.description} — split with ${friend.name}`,
        amount: share,
        date: e.created_at,
        direction: "you-paid",
        payerId: me,
        total,
        category,
      });
    } else if (paidBy?.user_id === friendId) {
      const myShare = splits.find((s) => s.user_id === me);
      const share = myShare ? Number(myShare.amount_owed) || 0 : 0;
      transactions.push({
        id: `e-${e.id}`,
        kind: "expense",
        group,
        description: `${e.description} — your share`,
        amount: share,
        date: e.created_at,
        direction: "you-owe",
        payerId: friendId,
        total,
        category,
      });
    }
  }

  for (const s of dataOrThrow("settlements", settlementResult)) {
    transactions.push({
      id: `s-${s.id}`,
      kind: "settlement",
      group: s.group_id ? groupNames.get(s.group_id) ?? "" : "",
      description: s.payee_id === me ? `${friend.name} settled up with you` : `You settled up with ${friend.name}`,
      amount: Number(s.amount) || 0,
      date: s.created_at,
      direction: "settled",
      payerId: s.payer_id,
      total: null,
      category: null,
    });
  }

  transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // The caller, so a new expense with this friend can include them.
  return json({ friend, me: { id: me, name: myName }, transactions });
};

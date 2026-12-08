export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, fetchUserExpenses, getFriendBalances } from "@/lib/database";

export const GET: APIRoute = async ({ params, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), { status: 401 });
  const { supabase, me } = session;

  const friendId = Number(params.id);
  if (!Number.isFinite(friendId)) {
    return new Response(JSON.stringify({ success: false, message: "Invalid friend" }), { status: 400 });
  }

  const { data: friendship } = await supabase
    .from("friendships")
    .select("id")
    .or(`and(user_id_1.eq.${me},user_id_2.eq.${friendId}),and(user_id_1.eq.${friendId},user_id_2.eq.${me})`)
    .eq("status", "accepted")
    .maybeSingle();

  if (!friendship) {
    return new Response(JSON.stringify({ success: false, message: "Not found" }), { status: 404 });
  }

  const { data: friendRow } = await supabase
    .from("users")
    .select("id, full_name, username, email, avatar_url")
    .eq("id", friendId)
    .single();
  if (!friendRow) {
    return new Response(JSON.stringify({ success: false, message: "Not found" }), { status: 404 });
  }

  const [{ groupNames, expenses }, { data: settlements }, [friendBalance]] = await Promise.all([
    fetchUserExpenses(supabase, me),
    supabase
      .from("settlements")
      .select("id, created_at, group_id, payer_id, payee_id, amount")
      .or(`and(payer_id.eq.${me},payee_id.eq.${friendId}),and(payer_id.eq.${friendId},payee_id.eq.${me})`)
      .order("created_at", { ascending: false }),
    getFriendBalances(supabase, { friendId }),
  ]);

  const friend = {
    id: friendRow.id,
    name: friendRow.full_name || friendRow.username || (friendRow.email ? friendRow.email.split("@")[0] : "User"),
    avatar: friendRow.avatar_url,
    username: friendRow.username,
    email: friendRow.email,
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
      });
    }
  }

  for (const s of settlements ?? []) {
    transactions.push({
      id: `s-${s.id}`,
      kind: "settlement",
      group: s.group_id ? groupNames.get(s.group_id) ?? "" : "",
      description: s.payee_id === me ? `${friend.name} settled up with you` : `You settled up with ${friend.name}`,
      amount: Number(s.amount) || 0,
      date: s.created_at,
      direction: "settled",
    });
  }

  transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return new Response(JSON.stringify({ friend, transactions }));
};

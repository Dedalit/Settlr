export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, fetchUserExpenses, getBalanceTotals } from "@/lib/database";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), { status: 401 });
  const { supabase, me } = session;

  const [{ groupNames, expenses }, { data: settlementRows }, { claims, debts, received, sent }] = await Promise.all([
    fetchUserExpenses(supabase, me),
    supabase
      .from("settlements")
      .select("id, created_at, group_id, payer_id, payee_id, amount")
      .or(`payer_id.eq.${me},payee_id.eq.${me}`)
      .order("created_at", { ascending: false }),
    getBalanceTotals(supabase),
  ]);
  const settlements = settlementRows ?? [];

  // collect names
  const involvedIds = new Set<number>([me]);
  for (const e of expenses) {
    for (const p of e.paid_by ?? []) involvedIds.add(p.user_id);
    for (const s of e.expense_split ?? []) involvedIds.add(s.user_id);
  }
  for (const s of settlements) {
    involvedIds.add(s.payer_id);
    involvedIds.add(s.payee_id);
  }
  const names = new Map<number, string>();
  const { data: userRows } = await supabase
    .from("users")
    .select("id, full_name, username, email")
    .in("id", [...involvedIds]);
  for (const u of userRows ?? []) {
    names.set(u.id, u.full_name || u.username || (u.email ? u.email.split("@")[0] : "User"));
  }

  const transactions: any[] = [];

  for (const e of expenses) {
    const paidBy = (e.paid_by ?? [])[0];
    const splits = e.expense_split ?? [];
    const group = groupNames.get(e.group_id) ?? "";

    if (paidBy?.user_id === me) {
      for (const s of splits) {
        if (s.user_id === me) continue;
        const share = Number(s.amount_owed) || 0;
        transactions.push({
          id: `e-${e.id}-${s.user_id}`,
          type: "owed-to-you",
          friend: names.get(s.user_id) ?? "User",
          group,
          description: `${e.description} — your payment`,
          amount: share,
          status: "pending",
          date: e.created_at,
        });
      }
    } else if (paidBy) {
      const mySplit = splits.find((s) => s.user_id === me);
      if (mySplit) {
        const share = Number(mySplit.amount_owed) || 0;
        transactions.push({
          id: `e-${e.id}-me`,
          type: "you-owe",
          friend: names.get(paidBy.user_id) ?? "User",
          group,
          description: `${e.description} — your share`,
          amount: share,
          status: "pending",
          date: e.created_at,
        });
      }
    }
  }

  for (const s of settlements) {
    const friend = s.payee_id === me ? names.get(s.payer_id) ?? "User" : names.get(s.payee_id) ?? "User";
    const description =
      s.payee_id === me
        ? `${friend} settled up with you`
        : `You settled up with ${friend}`;
    transactions.push({
      id: `s-${s.id}`,
      type: "settled",
      friend,
      group: s.group_id ? groupNames.get(s.group_id) ?? "" : "",
      description,
      amount: Number(s.amount) || 0,
      status: "settled",
      date: s.created_at,
    });
  }

  transactions.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const limited = transactions.slice(0, 50);

  const owedToYou = Math.max(0, Math.round((claims - received) * 100) / 100);
  const youOwe = Math.max(0, Math.round((debts - sent) * 100) / 100);

  return new Response(
    JSON.stringify({
      owedToYou,
      youOwe,
      netBalance: Math.round(((claims - received) - (debts - sent)) * 100) / 100,
      transactions: limited,
    })
  );
};

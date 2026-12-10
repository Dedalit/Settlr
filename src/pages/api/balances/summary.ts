export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, getBalanceTotals, getFriendBalances, getUsersByIds } from "@/lib/database";
import { json, unauthorized } from "@/lib/http";

const round2 = (n: number) => Math.round(n * 100) / 100;

// What the home-screen widget shows: the caller's totals (same figures as the dashboard) and the
// three people with the largest open balance. Positive balances mean the person owes the caller.
export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase } = session;

  const [{ claims, debts, received, sent }, balances] = await Promise.all([
    getBalanceTotals(supabase),
    getFriendBalances(supabase),
  ]);

  const top = balances
    .map((b) => ({ id: b.user_id, balance: round2(Number(b.balance) || 0) }))
    .filter((b) => Math.abs(b.balance) >= 0.01)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.id - b.id)
    .slice(0, 3);
  const users = await getUsersByIds(supabase, top.map((b) => b.id));

  return json({
    owedToYou: Math.max(0, round2(claims - received)),
    youOwe: Math.max(0, round2(debts - sent)),
    net: round2((claims - received) - (debts - sent)),
    people: top.map((b) => ({
      id: b.id,
      name: users.get(b.id)?.name ?? "User",
      avatar: users.get(b.id)?.avatar ?? null,
      balance: b.balance,
    })),
  });
};

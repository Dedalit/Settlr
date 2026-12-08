export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, getBalanceTotals, getSpendingSummary } from "@/lib/database";

const WEEKDAYS = ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"];
const MONTHS = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];

const round2 = (n: number) => Math.round(n * 100) / 100;

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), { status: 401 });
  const { supabase, me } = session;

  const [{ claims, debts, received, sent, pending_settls }, spending, { data: logRows }] = await Promise.all([
    getBalanceTotals(supabase),
    getSpendingSummary(supabase),
    supabase
      .from("activity_log")
      .select(`id, created_at, actor_id, event_type, payload, actor:users ( full_name, username, email )`)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  const log = logRows ?? [];

  const stats = {
    totalBalance: round2((claims - received) - (debts - sent)),
    youOwe: Math.max(0, round2(debts - sent)),
    owedToYou: Math.max(0, round2(claims - received)),
    pendingSettls: pending_settls,
  };

  const weeklySpending = WEEKDAYS.map((name, i) => ({ name, amount: spending.weekly[i] }));
  const categorySpending = spending.categories;
  const monthlyOverview = spending.monthly.map((m) => ({
    name: MONTHS[m.month - 1],
    total: m.total,
    settled: m.settled,
  }));

  // ---- recent activity ----
  const recentActivity = log.map((a: any) => {
    const actor = a.actor
      ? a.actor.full_name || a.actor.username || (a.actor.email ? a.actor.email.split("@")[0] : "User")
      : "User";
    const p = a.payload ?? {};
    let description = "";
    let kind = "owed";
    switch (a.event_type) {
      case "expense_added":
        description = `added expense: ${p.description ?? "Expense"} — €${Number(p.amount ?? 0).toFixed(2)}`;
        kind = a.actor_id === me ? "paid" : "owed";
        break;
      case "settlement":
        description = p.payee_id === me
          ? `settled up with ${p.payer_name ?? "someone"}`
          : `settled up with ${p.payee_name ?? "someone"}`;
        kind = p.payee_id === me ? "paid" : "settled";
        break;
      case "group_created":
        description = "created a group";
        break;
      case "group_renamed":
        description = `renamed a group to "${p.new ?? ""}"`;
        break;
      case "member_joined":
        description = "joined a group";
        break;
      case "member_removed":
        description = "left a group";
        break;
      default:
        description = a.event_type;
    }
    return { name: actor, description, time: a.created_at, kind };
  });

  return new Response(
    JSON.stringify({ stats, weeklySpending, categorySpending, monthlyOverview, recentActivity })
  );
};

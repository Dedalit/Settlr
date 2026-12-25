export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, displayName, getApiSession, getBalanceTotals, getSpendingSummary } from "@/lib/database";
import { json, unauthorized } from "@/lib/http";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const round2 = (n: number) => Math.round(n * 100) / 100;

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const [{ claims, debts, received, sent, pending_settls }, spending, logResult] = await Promise.all([
    getBalanceTotals(supabase),
    getSpendingSummary(supabase),
    supabase
      .from("activity_log")
      .select(`id, created_at, actor_id, event_type, payload, actor:users ( full_name, username )`)
      .order("created_at", { ascending: false })
      // entries of one payment have the same created_at
      .order("id")
      .limit(5),
  ]);
  const log = dataOrThrow("activity", logResult);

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
    const actor = displayName(a.actor);
    const p = a.payload ?? {};
    let description = "";
    let kind = "owed";
    switch (a.event_type) {
      case "expense_added":
        description = `added expense: ${p.description ?? "Expense"} — €${Number(p.amount ?? 0).toFixed(2)}`;
        kind = a.actor_id === me ? "paid" : "owed";
        break;
      case "settlement":
        description = p.payee_id === a.actor_id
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

  return json({ stats, weeklySpending, categorySpending, monthlyOverview, recentActivity });
};

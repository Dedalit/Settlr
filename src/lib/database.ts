import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUser } from "./supabase";

export interface UserRef {
  id: number;
  name: string;
  avatar: string | null;
}

// Signed-in users can't read users.email or users.phone, so names never fall back to the email.
export function displayName(
  user: { full_name: string | null; username: string | null } | null | undefined,
  fallback = "User"
): string {
  return user?.full_name || user?.username || fallback;
}

// The data of a query, or an exception (answered as a 500 by the middleware) when it failed. Without
// this check a failed query has `data: null`, which reads as "nothing found".
export function dataOrThrow<R extends { data: unknown; error: { message: string } | null }>(
  what: string,
  result: R
): Extract<R, { error: null }>["data"] {
  if (result.error) throw new Error(`${what} failed: ${result.error.message}`);
  return result.data as Extract<R, { error: null }>["data"];
}

export interface ApiSession {
  supabase: SupabaseClient;
  // From the verified access token; `user.amr` says how and when the user signed in.
  user: AuthUser;
  // The caller's numeric users.id.
  me: number;
}

// Middleware has already verified the session (cookie or bearer token), so only the numeric
// profile id is looked up here. null (answer 401) only when there is no profile or Supabase refuses the
// token, e.g. because it just expired; a lookup that fails throws, so it doesn't look like signed out.
export async function getApiSession({ user, supabase }: App.Locals): Promise<ApiSession | null> {
  if (!user || !supabase) return null;
  const result = await supabase.from("users").select("id").eq("auth_id", user.id).maybeSingle();
  if (result.status === 401) return null;
  const data = dataOrThrow("profile lookup", result);
  if (!data?.id) return null;
  return { supabase, user, me: data.id as number };
}

export async function getUsersByIds(supabase: SupabaseClient, ids: number[]): Promise<Map<number, UserRef>> {
  const map = new Map<number, UserRef>();
  if (ids.length === 0) return map;
  const result = await supabase
    .from("users")
    .select("id, full_name, username, avatar_url")
    .in("id", ids);
  for (const row of dataOrThrow("users", result)) {
    map.set(row.id, {
      id: row.id,
      name: displayName(row),
      avatar: row.avatar_url,
    });
  }
  return map;
}

export async function isGroupMember(supabase: SupabaseClient, groupId: number, userId: number): Promise<boolean> {
  // Postgres would reject 1.5 with an error; there is no such group.
  if (!Number.isSafeInteger(groupId)) return false;
  const result = await supabase
    .from("group_members")
    .select("id")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  return dataOrThrow("membership", result) !== null;
}

export async function getGroupMemberIds(supabase: SupabaseClient, groupId: number): Promise<number[]> {
  const result = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", groupId);
  return dataOrThrow("group members", result).map((r) => r.user_id).filter((id): id is number => id != null);
}

export async function fetchGroupExpenses(supabase: SupabaseClient, groupId: number) {
  const result = await supabase
    .from("expenses")
    .select(`
      id,
      group_id,
      description,
      value_amout,
      category,
      img_url,
      created_at,
      created_by,
      paid_by ( user_id, tot_paid ),
      expense_split ( user_id, amount_owed )
    `)
    .eq("group_id", groupId)
    .order("created_at", { ascending: false });
  return dataOrThrow("group expenses", result);
}

export async function fetchGroupSettlements(supabase: SupabaseClient, groupId: number) {
  const result = await supabase
    .from("settlements")
    .select("*")
    .eq("group_id", groupId)
    .order("created_at", { ascending: false });
  return dataOrThrow("group settlements", result);
}

// Names of the user's groups by id, and the expenses in those groups, newest first.
export async function fetchUserExpenses(supabase: SupabaseClient, userId: number) {
  const groupIds = await getUserGroupIds(supabase, userId);
  if (groupIds.length === 0) return { groupNames: new Map<number, string>(), expenses: [] };
  const [groups, expenses] = await Promise.all([
    supabase.from("groups").select("id, group_name").in("id", groupIds),
    supabase
      .from("expenses")
      .select("id, group_id, description, value_amout, category, created_at, paid_by ( user_id ), expense_split ( user_id, amount_owed )")
      .in("group_id", groupIds)
      .order("created_at", { ascending: false }),
  ]);
  return {
    groupNames: new Map<number, string>(dataOrThrow("groups", groups).map((g) => [g.id, g.group_name])),
    expenses: dataOrThrow("expenses", expenses),
  };
}

export interface FriendBalance {
  user_id: number;
  balance: number;
  settls: number;
  last_active: string | null;
}

export interface GroupBalance {
  user_id: number;
  balance: number;
  balance_with_you: number;
}

export interface GroupSummary {
  id: number;
  name: string;
  image_url: string | null;
  type: string;
  members: number;
  balance: number;
  total_settls: number;
  total_spent: number;
  last_active: string | null;
}

export interface BalanceTotals {
  claims: number;
  debts: number;
  received: number;
  sent: number;
  pending_settls: number;
}

export interface SpendingSummary {
  weekly: number[];
  categories: { name: string; value: number }[];
  monthly: { month: number; total: number; settled: number }[];
}

// Throws on failure: these are money figures, so an error must become a 500 and never look like a zero.
// Sent as a GET (these functions only read), so a dropped connection is retried like any other read.
// Undefined args are left out of the request, so the function's own defaults apply.
async function callFunction<T>(
  supabase: SupabaseClient,
  name: string,
  args: Record<string, number | undefined> = {}
): Promise<T> {
  return dataOrThrow(name, await supabase.rpc(name, args, { get: true })) as T;
}

// The caller's balance with each person; positive means they owe the caller. Without a groupId it's
// the sum over the groups the caller is in now, plus settlements recorded without a group.
// People without shared activity have no row.
export function getFriendBalances(
  supabase: SupabaseClient,
  { friendId, groupId }: { friendId?: number; groupId?: number } = {}
) {
  return callFunction<FriendBalance[]>(supabase, "get_friend_balances", { p_friend_id: friendId, p_group_id: groupId });
}

// Members without any activity in the group have no row.
export function getGroupBalances(supabase: SupabaseClient, groupId: number) {
  return callFunction<GroupBalance[]>(supabase, "get_group_balances", { p_group_id: groupId });
}

// Only groups the caller belongs to, with the caller's own balance in each.
export function getGroupSummaries(supabase: SupabaseClient, groupId?: number) {
  return callFunction<GroupSummary[]>(supabase, "get_group_summaries", { p_group_id: groupId });
}

export async function getBalanceTotals(supabase: SupabaseClient): Promise<BalanceTotals> {
  const [totals] = await callFunction<BalanceTotals[]>(supabase, "get_balance_totals");
  return totals;
}

export function getSpendingSummary(supabase: SupabaseClient) {
  return callFunction<SpendingSummary>(supabase, "get_spending_summary");
}

export async function getUserGroupIds(supabase: SupabaseClient, userId: number): Promise<number[]> {
  const result = await supabase.from("group_members").select("group_id").eq("user_id", userId);
  return dataOrThrow("groups of the user", result).map((r) => r.group_id).filter((id): id is number => id != null);
}

// The people the user is friends with right now (accepted friendships only).
export async function getFriendIds(supabase: SupabaseClient, userId: number): Promise<number[]> {
  const result = await supabase
    .from("friendships")
    .select("user_id_1, user_id_2")
    .or(`user_id_1.eq.${userId},user_id_2.eq.${userId}`)
    .eq("status", "accepted");
  return dataOrThrow("friends", result)
    .map((f) => (f.user_id_1 === userId ? f.user_id_2 : f.user_id_1))
    .filter((id): id is number => id != null);
}

// find a private 2-person group shared by the two users, if one exists
export async function findDirectGroup(supabase: SupabaseClient, me: number, friendId: number): Promise<number | null> {
  const myGroupIds = await getUserGroupIds(supabase, me);
  if (myGroupIds.length === 0) return null;
  const { data } = await supabase
    .from("group_members")
    .select("group_id")
    .eq("user_id", friendId)
    .in("group_id", myGroupIds);
  const sharedIds = new Set((data ?? []).map((r) => r.group_id));
  for (const gid of myGroupIds.filter((id) => sharedIds.has(id))) {
    const ids = await getGroupMemberIds(supabase, gid);
    if (ids.length === 2 && ids.includes(friendId) && ids.includes(me)) return gid;
  }
  return null;
}

export async function getUserName(supabase: SupabaseClient, userId: number): Promise<string> {
  const result = await supabase
    .from("users")
    .select("full_name, username")
    .eq("id", userId)
    .maybeSingle();
  return displayName(dataOrThrow("user name", result));
}

// log an event to activity_log as the given actor
export async function logActivity(
  supabase: SupabaseClient,
  actorId: number,
  eventType: string,
  groupId: number | null,
  payload: Record<string, unknown> = {}
) {
  await logActivities(supabase, actorId, eventType, [{ groupId, payload }]);
}

// several events of the same type by the same actor, in one request. A failure is only logged: what the
// entry is about has already been saved, so the request mustn't fail because of it.
export async function logActivities(
  supabase: SupabaseClient,
  actorId: number,
  eventType: string,
  entries: { groupId: number | null; payload: Record<string, unknown> }[]
) {
  const { error } = await supabase.from("activity_log").insert(
    entries.map(({ groupId, payload }) => ({
      actor_id: actorId,
      event_type: eventType,
      group_id: groupId,
      payload,
    }))
  );
  if (error) console.error(`activity_log ${eventType} failed:`, error.message);
}

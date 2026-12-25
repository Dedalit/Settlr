export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, displayName, getApiSession, getFriendIds, getUserGroupIds, getUsersByIds } from "@/lib/database";
import { json, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const [logResult, myGroupIds, myFriendIds] = await Promise.all([
    supabase
      .from("activity_log")
      .select(`
        id,
        created_at,
        group_id,
        actor_id,
        event_type,
        payload,
        actor:users ( full_name, username ),
        groups ( group_name )
      `)
      .order("created_at", { ascending: false })
      // entries of one payment have the same created_at
      .order("id")
      .limit(50),
    getUserGroupIds(supabase, me),
    getFriendIds(supabase, me),
  ]);
  const data = dataOrThrow("activity", logResult);

  // Ids the app turns into links, so only pages the caller can open now: entries stay visible after
  // leaving a group, and notifications after leaving it, declining an invite or removing a friend.
  const myGroups = new Set(myGroupIds);
  const myFriends = new Set(myFriendIds);
  const groupLink = (id: unknown) => (myGroups.has(Number(id)) ? Number(id) : null);
  const friendLink = (id: number) => (myFriends.has(id) ? id : null);

  const activities = data.map((a: any) => {
    const actor = displayName(a.actor);
    const group = a.groups?.group_name ?? null;
    const p = a.payload ?? {};

    let action = "";
    let amount: number | null = null;

    switch (a.event_type) {
      case "expense_added":
        action = `added expense: ${p.description ?? "Expense"} — €${Number(p.amount ?? 0).toFixed(2)}`;
        amount = p.amount != null ? Number(p.amount) : null;
        break;
      case "settlement":
        action = p.payee_id === a.actor_id
          ? `settled up with ${p.payer_name ?? "someone"}`
          : `settled up with ${p.payee_name ?? "someone"}`;
        amount = p.amount != null ? Number(p.amount) : null;
        break;
      case "member_joined":
        action = "joined the group";
        break;
      case "member_removed":
        action = "left the group";
        break;
      case "group_created":
        action = "created the group";
        break;
      case "group_renamed":
        action = `renamed the group from "${p.old ?? ""}" to "${p.new ?? ""}"`;
        break;
      default:
        action = a.event_type;
    }

    return {
      id: String(a.id),
      type: a.event_type,
      group,
      actor,
      action,
      amount,
      time: a.created_at,
      groupId: groupLink(a.group_id),
      actorId: a.actor_id,
      friendId: null,
    };
  });

  // Merge in the current user's notifications (friend requests, group invites, ...)
  const notifResult = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", me)
    .order("created_at", { ascending: false })
    .limit(50);
  const notifRows = dataOrThrow("notifications", notifResult);

  // An `expense_added` notification (for the people in an expense) is usually the same expense as an
  // `expense_added` entry above, which shows the amount. Show it only when that entry isn't in the feed.
  // Entries that carry an expense_id are matched on it; older ones on group, author and time.
  const loggedExpenseIds = new Set<string>();
  const loggedWithoutId: { groupId: string; actorId: number; time: number }[] = [];
  for (const a of data as any[]) {
    if (a.event_type !== "expense_added") continue;
    if (a.payload?.expense_id != null) loggedExpenseIds.add(String(a.payload.expense_id));
    else loggedWithoutId.push({ groupId: String(a.group_id), actorId: a.actor_id, time: new Date(a.created_at).getTime() });
  }
  const expenseAlreadyShown = (n: any) => {
    const p = n.payload ?? {};
    if (p.expense_id != null && loggedExpenseIds.has(String(p.expense_id))) return true;
    const time = new Date(n.created_at).getTime();
    return loggedWithoutId.some(
      (e) => e.actorId === n.actor_id && e.groupId === String(p.group_id) && Math.abs(e.time - time) < 2 * 60_000
    );
  };
  const visibleNotifs = notifRows.filter((n) => n.type !== "expense_added" || !expenseAlreadyShown(n));

  let notificationItems: any[] = [];
  if (visibleNotifs.length > 0) {
    const actorIds = [...new Set(visibleNotifs.map((n) => n.actor_id))];
    const users = await getUsersByIds(supabase, actorIds);

    notificationItems = visibleNotifs.map((n) => {
      const actor = users.get(n.actor_id)?.name ?? "User";
      const p = n.payload ?? {};
      let action = "";
      let group: string | null = null;
      let friendId: number | null = null;

      switch (n.type) {
        case "friend_request":
          action = "sent you a friend request";
          friendId = friendLink(n.actor_id);
          break;
        case "friend_request_accepted":
          action = "accepted your friend request";
          friendId = friendLink(n.actor_id);
          break;
        case "group_invite":
          action = `invited you to join ${p.group_name ?? "a group"}`;
          group = p.group_name ?? null;
          break;
        case "group_invite_accepted":
          action = `accepted your invite to join ${p.group_name ?? "a group"}`;
          group = p.group_name ?? null;
          break;
        case "expense_added":
          action = "added an expense you're part of";
          group = p.group_name ?? null;
          break;
        default:
          // a type this version doesn't know yet
          return null;
      }

      return {
        id: `n-${n.id}`,
        type: n.type,
        group,
        actor,
        action,
        amount: null,
        time: n.created_at,
        groupId: groupLink(p.group_id),
        actorId: n.actor_id,
        friendId,
      };
    }).filter((item) => item !== null);
  }

  const all = [...activities, ...notificationItems].sort(
    (a, b) => new Date(b.time).getTime() - new Date(a.time).getTime()
  );

  return json({ activities: all });
};

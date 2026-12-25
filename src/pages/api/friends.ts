export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, displayName, getApiSession, getFriendBalances } from "@/lib/database";
import { json, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const [friendshipResult, friendBalances] = await Promise.all([
    supabase
      .from("friendships")
      .select("id, user_id_1, user_id_2, status")
      .or(`user_id_1.eq.${me},user_id_2.eq.${me}`),
    getFriendBalances(supabase),
  ]);

  const friendships = dataOrThrow("friendships", friendshipResult);
  const accepted = friendships.filter((f) => f.status === "accepted");
  const pendingIncoming = friendships.filter((f) => f.status === "pending" && f.user_id_2 === me);

  const friendIds = accepted.map((f) => (f.user_id_1 === me ? f.user_id_2 : f.user_id_1));
  const friendshipIds = new Map(accepted.map((f) => [f.user_id_1 === me ? f.user_id_2 : f.user_id_1, f.id]));
  const requestorIds = pendingIncoming.map((f) => f.user_id_1);

  const allIds = [...new Set([...friendIds, ...requestorIds])];
  const users: Record<number, any> = {};
  if (allIds.length > 0) {
    const result = await supabase
      .from("users")
      .select("id, full_name, username, avatar_url")
      .in("id", allIds);
    for (const u of dataOrThrow("users", result)) {
      users[u.id] = {
        id: u.id,
        name: displayName(u),
        username: u.username,
        avatar: u.avatar_url,
      };
    }
  }

  const balances = new Map(friendBalances.map((b) => [b.user_id, b]));
  const friends = friendIds.map((fid) => {
    const b = balances.get(fid);
    return {
      id: fid,
      ...users[fid],
      // Removing a friend deletes this friendship (DELETE /api/friendships/:friendship_id).
      friendship_id: friendshipIds.get(fid),
      balance: b?.balance ?? 0,
      settls: b?.settls ?? 0,
      lastActive: b?.last_active ?? null,
    };
  });

  const requests = pendingIncoming.map((f) => {
    const u = users[f.user_id_1];
    return {
      friendship_id: f.id,
      id: f.user_id_1,
      name: u?.name ?? "User",
      username: u?.username ?? null,
      avatar: u?.avatar ?? null,
    };
  });

  return json({ friends, requests });
};

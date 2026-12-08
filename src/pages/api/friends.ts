export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, getFriendBalances } from "@/lib/database";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), { status: 401 });
  const { supabase, me } = session;

  const [{ data: friendships }, friendBalances] = await Promise.all([
    supabase
      .from("friendships")
      .select("id, user_id_1, user_id_2, status")
      .or(`user_id_1.eq.${me},user_id_2.eq.${me}`),
    getFriendBalances(supabase),
  ]);

  const accepted = (friendships ?? []).filter((f) => f.status === "accepted");
  const pendingIncoming = (friendships ?? []).filter((f) => f.status === "pending" && f.user_id_2 === me);

  const friendIds = accepted.map((f) => (f.user_id_1 === me ? f.user_id_2 : f.user_id_1));
  const requestorIds = pendingIncoming.map((f) => f.user_id_1);

  const allIds = [...new Set([...friendIds, ...requestorIds])];
  const users: Record<number, any> = {};
  if (allIds.length > 0) {
    const { data } = await supabase
      .from("users")
      .select("id, full_name, username, email, avatar_url")
      .in("id", allIds);
    for (const u of data ?? []) {
      users[u.id] = {
        id: u.id,
        name: u.full_name || u.username || (u.email ? u.email.split("@")[0] : "User"),
        username: u.username,
        avatar: u.avatar_url,
        email: u.email,
      };
    }
  }

  const balances = new Map(friendBalances.map((b) => [b.user_id, b]));
  const friends = friendIds.map((fid) => {
    const b = balances.get(fid);
    return {
      id: fid,
      ...users[fid],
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
      email: u?.email ?? null,
    };
  });

  return new Response(JSON.stringify({ friends, requests }));
};

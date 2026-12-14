export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, getUsersByIds } from "@/lib/database";
import { json, jsonError, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const { data: rows, error } = await supabase
    .from("notifications")
    .select("*")
    .eq("user_id", me)
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    return jsonError(500, "server_error", error.message);
  }

  const actorIds = [...new Set((rows ?? []).map((n) => n.actor_id))];
  const names = await getUsersByIds(supabase, actorIds);

  const notifications = (rows ?? []).map((n) => ({
    id: n.id,
    type: n.type,
    actor: names.get(n.actor_id)?.name ?? "User",
    actor_id: n.actor_id,
    payload: n.payload ?? {},
    read: n.read,
    created_at: n.created_at,
  }));

  const unread = (rows ?? []).filter((n) => !n.read).length;

  return json({ unread, notifications });
};

export const PATCH: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const { error } = await supabase
    .from("notifications")
    .update({ read: true })
    .eq("user_id", me)
    .eq("read", false);

  if (error) {
    return jsonError(500, "server_error", error.message);
  }

  return json({ success: true });
};

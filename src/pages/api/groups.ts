export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, getGroupSummaries, logActivity } from "@/lib/database";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), { status: 401 });

  const summaries = await getGroupSummaries(session.supabase);
  const groups = summaries.map((g) => ({
    id: g.id,
    name: g.name,
    image_url: g.image_url,
    type: g.type,
    members: g.members,
    balance: g.balance,
    totalSettls: g.total_settls,
    totalSpent: g.total_spent,
    lastActive: g.last_active,
  }));

  return new Response(JSON.stringify({ groups }));
};

export const POST: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return new Response(JSON.stringify({ success: false, message: "Unauthorized" }), { status: 401 });
  const { supabase, me } = session;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ success: false, message: "Invalid JSON" }), { status: 400 });
  }

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) {
    return new Response(JSON.stringify({ success: false, message: "Group name is required" }), { status: 400 });
  }

  const { data: group, error } = await supabase
    .from("groups")
    .insert({
      group_name: name,
      image_url: typeof body.imageUrl === "string" && body.imageUrl ? body.imageUrl : null,
      type: typeof body.type === "string" && body.type ? body.type : "other",
      created_by: me,
    })
    .select("id, group_name")
    .single();

  if (error || !group) {
    return new Response(JSON.stringify({ success: false, message: error?.message || "Could not create group" }), { status: 500 });
  }

  await supabase.from("group_members").insert({ user_id: me, group_id: group.id });
  await logActivity(supabase, me, "group_created", group.id, {});

  return new Response(JSON.stringify({ success: true, group: { id: group.id, name: group.group_name } }));
};

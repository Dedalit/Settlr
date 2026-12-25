export const prerender = false;

import type { APIRoute } from "astro";
import { getApiSession, getGroupSummaries, logActivity } from "@/lib/database";
import { invalidJson, json, jsonError, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();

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

  return json({ groups });
};

export const POST: APIRoute = async ({ request, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return invalidJson();
  }

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (!name) {
    return jsonError(400, "validation_failed", "Group name is required");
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
    return jsonError(500, "server_error", error?.message || "Could not create group");
  }

  // Without this row the group is in nobody's list, so it doesn't count as created.
  const { error: memberError } = await supabase.from("group_members").insert({ user_id: me, group_id: group.id });
  if (memberError) {
    console.error("group_members insert failed:", memberError.message);
    return jsonError(500, "server_error", "Could not create group");
  }
  await logActivity(supabase, me, "group_created", group.id, {});

  return json({ success: true, group: { id: group.id, name: group.group_name } });
};

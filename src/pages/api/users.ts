export const prerender = false;

import type { APIRoute } from "astro";
import { dataOrThrow, displayName, getApiSession } from "@/lib/database";
import { json, unauthorized } from "@/lib/http";

export const GET: APIRoute = async ({ url, locals }) => {
  const session = await getApiSession(locals);
  if (!session) return unauthorized();
  const { supabase, me } = session;

  const q = (url.searchParams.get("q") ?? "").trim();
  if (!q) return json({ users: [] });

  // Quoted so that commas, parentheses and quotes in the search text can't change the filter.
  const like = `"%${q.replace(/[\\"]/g, "\\$&")}%"`;
  const [nameResult, emailResult, friendshipResult] = await Promise.all([
    supabase
      .from("users")
      .select("id, full_name, username, avatar_url")
      .neq("id", me)
      // Deleted accounts keep their profile (as "Deleted user") without a login.
      .not("auth_id", "is", null)
      .or(`full_name.ilike.${like},username.ilike.${like}`)
      .limit(10),
    // Emails only match as a complete address.
    /^\S+@\S+$/.test(q) ? supabase.rpc("find_user_id_by_email", { p_email: q }) : { data: null, error: null },
    supabase
      .from("friendships")
      .select("user_id_1, user_id_2, status")
      .or(`user_id_1.eq.${me},user_id_2.eq.${me}`),
  ]);

  const matches = dataOrThrow("name search", nameResult);
  const emailMatchId = dataOrThrow("email search", emailResult);
  const friendships = dataOrThrow("friendships", friendshipResult);

  let excluded = new Set<number>();
  let requestSent = new Set<number>();
  for (const f of friendships) {
    const other = f.user_id_1 === me ? f.user_id_2 : f.user_id_1;
    if (f.status === "accepted") {
      excluded.add(other);
    } else if (f.status === "pending") {
      if (f.user_id_1 === me) requestSent.add(other);
      else excluded.add(other);
    }
  }

  if (
    emailMatchId != null &&
    emailMatchId !== me &&
    !excluded.has(emailMatchId) &&
    !matches.some((u) => u.id === emailMatchId)
  ) {
    const emailMatchResult = await supabase
      .from("users")
      .select("id, full_name, username, avatar_url")
      .eq("id", emailMatchId)
      .maybeSingle();
    const emailMatch = dataOrThrow("email match", emailMatchResult);
    if (emailMatch) matches.unshift(emailMatch);
  }

  const users = matches
    .filter((u) => !excluded.has(u.id))
    .slice(0, 10)
    .map((u) => ({
      id: u.id,
      name: displayName(u),
      username: u.username,
      avatar: u.avatar_url,
      requestSent: requestSent.has(u.id),
    }));

  return json({ users });
};

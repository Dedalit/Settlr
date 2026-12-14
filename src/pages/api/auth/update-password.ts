export const prerender = false;

import type { APIRoute } from "astro";
import { createClient } from "../../../lib/supabase";
import { json, jsonError } from "../../../lib/http";

export const POST: APIRoute = async ({ request, cookies }) => {
  const body = await request.json().catch(() => ({}));
  const password = body.password;

  if (!password) {
    return jsonError(400, "validation_failed", "Password is required.");
  }

  const supabase = createClient({ request, cookies });

  const { error } = await supabase.auth.updateUser({
    password: password,
  });

  if (error) {
    return jsonError(400, "auth_failed", error.message);
  }

  return json({ success: true, message: "Password updated successfully." });
};

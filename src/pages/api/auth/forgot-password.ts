export const prerender = false;

import type { APIRoute } from "astro";
import { createClient } from "../../../lib/supabase";
import { json, jsonError } from "../../../lib/http";

export const POST: APIRoute = async ({ request, cookies, url }) => {
  const formData = await request.formData();
  const email = formData.get("email")?.toString();

  if (!email) {
    return jsonError(400, "validation_failed", "Enter a valid email address.");
  }

  const supabase = createClient({ request, cookies });

  const redirectTo = `${url.origin}/auth/update-password`;

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo,
  });

  if (error) {
    return jsonError(400, "auth_failed", error.message);
  }

  return json({ success: true, message: "Check your inbox for the password reset link." });
};

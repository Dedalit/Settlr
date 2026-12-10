export const prerender = false;

import type { APIRoute } from "astro";
import { createClient } from "@/lib/supabase";
import { json, jsonError } from "@/lib/http";

export const POST: APIRoute = async ({ request, cookies }) => {
  const formData = await request.formData();
  const email = formData.get("email")?.toString();
  const password = formData.get("password")?.toString();
  const fullName = formData.get("fullName")?.toString().trim();
  const phone = formData.get("phone")?.toString();
  const username = formData.get("username")?.toString();

  if (!email || !password || !fullName) {
    return jsonError(400, "validation_failed", "Please fill in all required fields.");
  }

  const supabase = createClient({ request, cookies });

  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: {
        full_name: fullName,
        username: username || "",
        phone: phone || "",
      },
    },
  });

  if (error) {
    return jsonError(400, "auth_failed", error.message);
  }

  return json({ success: true, message: "Check your email to confirm your account." });
};

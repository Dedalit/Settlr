// Tells Astro not to prerender this route at build time.
export const prerender = false;

import type { APIRoute } from "astro";
import { createClient } from "../../../lib/supabase";
import { json, jsonError } from "../../../lib/http";

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    const formData = await request.formData();
    const email = formData.get("email")?.toString();
    const password = formData.get("password")?.toString();

    if (!email || !password) {
      return jsonError(400, "validation_failed", "Email and password are required");
    }

    const supabase = createClient({ request, cookies });

    // signInWithPassword sets the session cookies through createClient.
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      return jsonError(401, "auth_failed", error.message);
    }

    return json({ success: true, message: "Signed in successfully" });
  } catch (err: any) {
    return jsonError(500, "server_error", err?.message || "Internal server error");
  }
};

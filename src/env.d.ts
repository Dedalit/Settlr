import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuthUser } from "./lib/supabase";

declare global {
  namespace App {
    interface Locals {
      // Set by src/middleware.ts on protected routes: the verified user, and a Supabase client that
      // runs as that user (cookie session on the web, the app's access token for the app).
      user?: AuthUser;
      supabase?: SupabaseClient;
    }
  }
}

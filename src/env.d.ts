import type { User } from "@supabase/supabase-js";
import type { createClient } from "./lib/supabase";

declare global {
  namespace App {
    interface Locals {
      user?: User;
      supabase?: ReturnType<typeof createClient>;
    }
  }
}

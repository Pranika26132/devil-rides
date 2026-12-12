import { createClient } from "@supabase/supabase-js";
import { supabaseSecretKey, supabaseUrl } from "../env";

/**
 * Server-only client that BYPASSES Row Level Security.
 * Only use for admin stats and account deletion, never with user input as a filter
 * you haven't checked.
 */
export function createAdminClient() {
  if (typeof window !== "undefined") throw new Error("Admin client is server-only");
  return createClient(supabaseUrl(), supabaseSecretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

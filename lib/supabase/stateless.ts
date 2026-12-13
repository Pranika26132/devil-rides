import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "../env";

/** Server-only client that keeps no session and sets no cookies (anon role). */
export function createStatelessClient() {
  return createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

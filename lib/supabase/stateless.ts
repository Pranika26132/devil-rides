import { createClient } from "@supabase/supabase-js";
import { supabasePublishableKey, supabaseUrl } from "../env";

const NO_SESSION = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

/** Server-only client that keeps no session and sets no cookies (anon role). */
export function createStatelessClient() {
  return createClient(supabaseUrl(), supabasePublishableKey(), { auth: NO_SESSION });
}

/** Server-only client acting as the user who owns `accessToken`, without cookies. */
export function createClientAs(accessToken: string) {
  return createClient(supabaseUrl(), supabasePublishableKey(), {
    auth: NO_SESSION,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

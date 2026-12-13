"use server";

import { redirect } from "next/navigation";
import { pollLoginFlow, startLoginFlow, type PollStatus, type StartResult } from "@/lib/login-flow";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { createStatelessClient } from "@/lib/supabase/stateless";

/** Email a sign-in link for a new pending request. The secret goes back to this browser only. */
export async function startLogin(email: string): Promise<StartResult> {
  return startLoginFlow({ anon: createStatelessClient(), siteUrl: siteUrl() }, email);
}

/** The waiting browser asks: am I signed in yet? */
export async function pollLogin(id: string, secret: string): Promise<PollStatus> {
  return pollLoginFlow({ anon: createStatelessClient(), cookie: await createClient() }, id, secret);
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

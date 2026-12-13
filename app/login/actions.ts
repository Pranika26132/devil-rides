"use server";

import { redirect } from "next/navigation";
import { safeNext } from "@/lib/auth";
import { isSignedInFlow, startLoginFlow, type StartResult } from "@/lib/login-flow";
import { siteUrl } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { createStatelessClient } from "@/lib/supabase/stateless";

/** Email a sign-in link that brings you back to `next`. */
export async function startLogin(email: string, next?: string): Promise<StartResult> {
  return startLoginFlow({ anon: createStatelessClient(), siteUrl: siteUrl() }, email, safeNext(next));
}

/** The waiting tab asks: is this browser signed in yet? */
export async function isSignedIn(): Promise<boolean> {
  return isSignedInFlow({ cookie: await createClient() });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/");
}

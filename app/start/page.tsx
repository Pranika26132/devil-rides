import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser, safeNext } from "@/lib/auth";
import StartGuest from "./StartGuest";

export const metadata: Metadata = { title: "Getting started" };

// Joining or posting with no account lands here: a guest account is created
// in the browser, then profile setup (first name + a way to reach you), then
// back to what they tapped.
export default async function StartPage({ searchParams }: PageProps<"/start">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const setup = `/profile?setup=1&next=${encodeURIComponent(next)}`;
  const { user } = await getSessionUser();
  if (user) redirect(setup);
  return <StartGuest then={setup} loginNext={next} />;
}

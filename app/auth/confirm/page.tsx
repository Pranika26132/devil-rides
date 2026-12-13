import type { Metadata } from "next";
import ConfirmClient from "./ConfirmClient";

export const metadata: Metadata = { title: "Sign in" };

// Fallback for links without a request id (e.g. if Supabase used the Site URL):
// signs in on this device only.
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return <ConfirmClient tokenHash={str(sp.token_hash)} type={str(sp.type) || "email"} />;
}

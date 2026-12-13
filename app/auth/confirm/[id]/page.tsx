import type { Metadata } from "next";
import { isUuid } from "@/lib/login";
import ConfirmClient from "../ConfirmClient";

export const metadata: Metadata = { title: "Sign in" };

// The email link: /auth/confirm/<request id>?token_hash=…&type=email
export default async function ConfirmRequestPage({ params, searchParams }: PageProps<"/auth/confirm/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return <ConfirmClient id={isUuid(id) ? id : undefined} tokenHash={str(sp.token_hash)} type={str(sp.type) || "email"} />;
}

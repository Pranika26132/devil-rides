import type { Metadata } from "next";
import { safeNext } from "@/lib/auth";
import ConfirmClient from "./ConfirmClient";

export const metadata: Metadata = { title: "Sign in" };

// The email link: /auth/confirm?token_hash=…&type=email
// Shows a "Sign in" button; verifying happens only on tap (Duke's scanner opens links).
export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return (
    <ConfirmClient
      tokenHash={str(sp.token_hash)}
      type={str(sp.type) || "email"}
      next={str(sp.next) ? safeNext(str(sp.next)) : undefined}
    />
  );
}

import type { Metadata } from "next";
import { decodeNext } from "@/lib/login";
import ConfirmClient from "../ConfirmClient";

export const metadata: Metadata = { title: "Sign in" };

// The email link: /auth/confirm/<where you were, encoded>?token_hash=…&type=email
// (Older links carried a request id here; that just decodes to nothing → /my.)
export default async function ConfirmNextPage({ params, searchParams }: PageProps<"/auth/confirm/[next]">) {
  const { next } = await params;
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  return <ConfirmClient tokenHash={str(sp.token_hash)} type={str(sp.type) || "email"} next={decodeNext(next)} />;
}

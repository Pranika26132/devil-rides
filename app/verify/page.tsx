import type { Metadata } from "next";
import Link from "next/link";
import { requireUser, safeNext } from "@/lib/auth";
import { testEmails } from "@/lib/duke";
import VerifyForm from "./VerifyForm";

export const metadata: Metadata = { title: "Verify your Duke email" };

export default async function VerifyPage({ searchParams }: PageProps<"/verify">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const { supabase, user } = await requireUser(`/verify?next=${encodeURIComponent(next)}`);
  const { data: profile } = await supabase.from("profiles").select("verified").eq("id", user.id).maybeSingle<{ verified: boolean }>();

  if (!user.isAnonymous || profile?.verified) {
    return (
      <div className="space-y-4">
        <h1 className="title">You&apos;re verified ✓</h1>
        <p className="text-muted">Riders now see &ldquo;Verified Duke student ✓&rdquo; next to your name.</p>
        <Link href={next} className="btn-primary w-full">
          Continue
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">Verify your Duke email</h1>
        <p className="mt-1 text-muted">
          Others will see &ldquo;Verified Duke student ✓&rdquo; next to your name. Riders are much more likely to join
          verified rides. You keep this account, your rides and your profile.
        </p>
      </div>
      <VerifyForm next={next} testEmails={testEmails()} />
    </div>
  );
}

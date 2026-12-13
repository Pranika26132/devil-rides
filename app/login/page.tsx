import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { getSessionUser, safeNext, startUrl } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { testEmails } from "@/lib/duke";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const { user } = await getSessionUser();
  if (user && !user.isAnonymous) redirect(next);

  const errors: Record<string, string> = {
    duke: "Only @duke.edu email addresses can use this app.",
    link: "That sign-in link didn't work. It may have expired or been used already. Send yourself a new one.",
  };
  const initialError = typeof sp.error === "string" ? errors[sp.error] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">Sign in to {APP_NAME}</h1>
        <p className="mt-1 text-muted">Already verified your Duke email? Sign in with it. No password needed.</p>
      </div>
      {user?.isAnonymous && (
        <p className="notice">
          You&apos;re using a guest account. Signing in switches this browser to your Duke account; this guest account&apos;s
          rides stay behind. To keep them,{" "}
          <Link href={`/verify?next=${encodeURIComponent(next)}`} className="font-semibold underline">
            verify this account instead
          </Link>
          .
        </p>
      )}
      <LoginForm next={next} initialError={initialError} testEmails={testEmails()} />
      {!user && (
        <div className="space-y-2 border-t border-line pt-5">
          <p className="text-sm text-muted">New here? You don&apos;t need an email to get started.</p>
          <Link href={startUrl(next)} className="btn-secondary w-full">
            Continue without an email
          </Link>
        </div>
      )}
    </div>
  );
}

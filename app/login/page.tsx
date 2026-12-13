import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser, safeNext } from "@/lib/auth";
import { APP_NAME } from "@/lib/config";
import { testEmails } from "@/lib/duke";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : undefined);
  const { user } = await getSessionUser();
  if (user) redirect(next);

  const errors: Record<string, string> = {
    duke: "Only @duke.edu email addresses can use this app.",
    link: "That sign-in link didn't work. It may have expired, been used already, or been opened in a different browser. Send yourself a new one and open it in this browser.",
  };
  const initialError = typeof sp.error === "string" ? errors[sp.error] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] text-navy">Sign in to {APP_NAME}</h1>
        <p className="mt-1 text-muted">Confirm you&apos;re a Duke student. No password needed.</p>
      </div>
      <div className="card">
        <LoginForm next={next} initialError={initialError} testEmails={testEmails()} />
      </div>
    </div>
  );
}

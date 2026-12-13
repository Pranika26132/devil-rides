"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useResendCountdown } from "@/components/SendLink";
import { DUKE_EMAIL_RE } from "@/lib/duke";
import { checkVerified, startVerify, type VerifyStart } from "./actions";

export default function VerifyForm({ next, testEmails = [] }: { next: string; testEmails?: string[] }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<{ email: string; at: number } | null>(null);
  const [error, setError] = useState<Extract<VerifyStart, { ok: false }>>();
  const [sending, start] = useTransition();
  const resendIn = useResendCountdown(sent?.at ?? null);
  const normalized = email.trim().toLowerCase();
  const ok = DUKE_EMAIL_RE.test(normalized) || testEmails.includes(normalized);

  const send = (address: string) =>
    start(async () => {
      setError(undefined);
      const r = await startVerify(address);
      if (!r.ok) return setError(r);
      setSent({ email: r.email, at: Date.now() });
    });

  // Once the link is clicked (on any device), this page moves on by itself.
  const busy = useRef(false);
  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (await checkVerified()) window.location.replace(next);
    } catch {
      // offline for a moment; try again on the next focus
    } finally {
      busy.current = false;
    }
  }, [next]);
  useEffect(() => {
    if (!sent) return;
    const onVisible = () => document.visibilityState === "visible" && void check();
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    const t = setInterval(check, 5000);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(t);
    };
  }, [sent, check]);

  if (sent) {
    return (
      <div className="space-y-5" aria-live="polite">
        <div className="space-y-2">
          <p className="text-lg font-semibold">Check your Duke inbox</p>
          <p className="text-muted">
            We sent a link to <span className="font-semibold text-ink">{sent.email}</span>. Open it on any device and tap{" "}
            <b>Verify</b>. It can take up to 2 minutes (check Junk too). This page continues once you&apos;re verified.
          </p>
        </div>
        <button type="button" className="btn-secondary w-full" disabled={resendIn > 0 || sending} onClick={() => send(sent.email)}>
          {sending ? "Sending…" : resendIn > 0 ? `Send a new link in ${resendIn}s` : "Send a new link"}
        </button>
        <button type="button" className="btn-ghost w-full" onClick={() => setSent(null)}>
          Use a different email
        </button>
        {error && <p className="error">{error.error}</p>}
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) send(normalized);
      }}
    >
      <div>
        <label htmlFor="email" className="label">
          Duke email
        </label>
        <input
          id="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          required
          placeholder="netid@duke.edu"
          className="field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        {email.includes("@") && !ok && <p className="mt-2 text-sm text-danger">Only @duke.edu addresses can be verified.</p>}
      </div>
      {error && (
        <div className="space-y-2">
          <p className="error">{error.error}</p>
          {error.signIn && (
            <Link href={`/login?next=${encodeURIComponent(next)}`} className="btn-secondary w-full">
              Sign in with that email
            </Link>
          )}
        </div>
      )}
      <button className="btn-primary w-full" disabled={sending || !ok}>
        {sending ? "Sending…" : "Email me a verification link"}
      </button>
    </form>
  );
}

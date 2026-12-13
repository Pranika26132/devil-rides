"use client";

import { useEffect, useState, useTransition } from "react";
import { startLogin } from "@/app/login/actions";
import { DUKE_EMAIL_RE } from "@/lib/duke";
import { RESEND_AFTER_MS, writePendingRaw, type PendingLogin } from "@/lib/login";

/** Seconds until `sentAt + RESEND_AFTER_MS`, ticking down to 0. */
export function useResendCountdown(sentAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (sentAt === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sentAt]);
  return sentAt === null ? 0 : Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));
}

/** Remember the sign-in this browser is waiting on (and tell this tab). */
export function savePending(p: PendingLogin | null) {
  writePendingRaw(p ? JSON.stringify(p) : null);
  window.dispatchEvent(new Event(PENDING_EVENT));
}
export const PENDING_EVENT = "devilrides-pending-changed";

/**
 * Email field + "Send a new link", for when a link didn't work. Never a dead
 * end: sending again is always right here.
 */
export default function SendLink({ next, defaultEmail = "" }: { next: string; defaultEmail?: string }) {
  const [email, setEmail] = useState(defaultEmail);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [sentTo, setSentTo] = useState<string>();
  const [error, setError] = useState<string>();
  const [sending, start] = useTransition();
  const wait = useResendCountdown(sentAt);
  const normalized = email.trim().toLowerCase();
  const ok = DUKE_EMAIL_RE.test(normalized);

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok || wait > 0) return;
        setError(undefined);
        start(async () => {
          const r = await startLogin(normalized, next);
          if (!r.ok) return setError(r.error);
          const now = Date.now();
          savePending({ email: r.email, next, sentAt: now });
          setSentAt(now);
          setSentTo(r.email);
        });
      }}
    >
      <div>
        <label htmlFor="resend-email" className="label">
          Duke email
        </label>
        <input
          id="resend-email"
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
      </div>
      {error && <p className="error">{error}</p>}
      {sentTo && (
        <p className="notice" aria-live="polite">
          New link sent to <span className="font-semibold">{sentTo}</span>. Check your Duke inbox. It can take up to 2
          minutes (check Junk too).
        </p>
      )}
      <button className="btn-primary w-full" disabled={sending || !ok || wait > 0}>
        {sending ? "Sending…" : wait > 0 ? `Send a new link in ${wait}s` : "Send a new link"}
      </button>
    </form>
  );
}

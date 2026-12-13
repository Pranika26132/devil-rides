"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { DUKE_EMAIL_RE } from "@/lib/duke";
import { AUTH_CHANNEL, LOGIN_TTL_MS, matchCode, parsePending, POLL_MS, readPendingRaw, RESEND_AFTER_MS, writePendingRaw, type PendingLogin } from "@/lib/login";
import { pollLogin, startLogin } from "./actions";

interface Props {
  next: string;
  initialError?: string;
  /** Local-dev test addresses that may sign in too (always empty in production). */
  testEmails?: string[];
}

// The pending request lives in localStorage so the link page (same browser)
// can find it, and so a refresh of this page keeps waiting.
const CHANGED = "devilrides-pending-changed";
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(CHANGED, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(CHANGED, cb);
  };
}
// If storage is blocked, keep the pending request in memory for this tab.
let memoryRaw: string | null = null;
const readRaw = () => readPendingRaw() ?? memoryRaw;
function savePending(p: PendingLogin | null) {
  memoryRaw = p ? JSON.stringify(p) : null;
  writePendingRaw(memoryRaw);
  window.dispatchEvent(new Event(CHANGED));
}

export default function LoginForm({ next, initialError, testEmails = [] }: Props) {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const pending = parsePending(raw);
  const [error, setError] = useState(initialError);
  const [sending, startSending] = useTransition();

  const send = useCallback(
    (email: string) => {
      setError(undefined);
      startSending(async () => {
        const r = await startLogin(email);
        if (!r.ok) {
          savePending(null);
          setError(r.error);
          return;
        }
        savePending({ id: r.id, secret: r.secret, email: r.email, next, expiresAt: r.expiresAt });
      });
    },
    [next],
  );

  if (pending) {
    return (
      <Waiting
        key={pending.id}
        pending={pending}
        resending={sending}
        onResend={() => send(pending.email)}
        onReset={() => savePending(null)}
      />
    );
  }
  return <EmailStep sending={sending} error={error} testEmails={testEmails} onSubmit={send} />;
}

function EmailStep({
  sending,
  error,
  testEmails,
  onSubmit,
}: {
  sending: boolean;
  error?: string;
  testEmails: string[];
  onSubmit: (email: string) => void;
}) {
  const [email, setEmail] = useState("");
  const normalized = email.trim().toLowerCase();
  const isTestEmail = testEmails.includes(normalized);
  const looksDuke = DUKE_EMAIL_RE.test(normalized) || isTestEmail;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (looksDuke) onSubmit(normalized);
      }}
    >
      <div>
        <label htmlFor="email" className="label">
          Duke email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          required
          placeholder="netid@duke.edu"
          className="field"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          pattern={isTestEmail ? undefined : "[A-Za-z0-9._%+\\-]+@[Dd][Uu][Kk][Ee]\\.[Ee][Dd][Uu]"}
          title="Use your @duke.edu email address"
        />
        {email.includes("@") && !looksDuke && <p className="mt-2 text-sm text-danger">Only @duke.edu addresses can sign in.</p>}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="btn-primary w-full" disabled={sending || !looksDuke}>
        {sending ? "Sending…" : "Email me a sign-in link"}
      </button>
    </form>
  );
}

/** Waits for the link to be used here or approved on another device, then continues. */
function Waiting({
  pending,
  resending,
  onResend,
  onReset,
}: {
  pending: PendingLogin;
  resending: boolean;
  onResend: () => void;
  onReset: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [expired, setExpired] = useState(false);
  const busy = useRef(false);
  const sentAt = pending.expiresAt - LOGIN_TTL_MS;
  const resendIn = Math.max(0, Math.ceil((sentAt + RESEND_AFTER_MS - now) / 1000));

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const status = await pollLogin(pending.id, pending.secret);
      if (status === "done") {
        savePending(null);
        window.location.replace(pending.next); // full load so the page sees the new session
      } else if (status === "expired" || status === "invalid") {
        setExpired(true);
      }
    } catch {
      // offline for a moment: try again next tick
    } finally {
      busy.current = false;
    }
  }, [pending]);

  useEffect(() => {
    if (expired) return;
    const poll = setInterval(check, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    // The link page in this browser announces when it has signed in.
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(AUTH_CHANNEL) : null;
    if (channel) channel.onmessage = () => void check();
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
      channel?.close();
      window.removeEventListener("focus", onFocus);
    };
  }, [check, expired]);

  if (expired || now >= pending.expiresAt) {
    return (
      <div className="space-y-4">
        <p className="error">This sign-in link expired or was already used.</p>
        <button type="button" className="btn-primary w-full" disabled={resending} onClick={onResend}>
          {resending ? "Sending…" : "Send a new link"}
        </button>
        <button type="button" className="btn-ghost w-full" onClick={onReset}>
          Use a different email
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5" aria-live="polite">
      <div className="space-y-2">
        <p className="text-lg font-semibold">Check your Duke inbox</p>
        <p className="text-muted">
          We sent a sign-in link to <span className="font-semibold text-ink">{pending.email}</span>. It can take up to 2
          minutes. You can open the link on your phone or this computer.
        </p>
        <p className="text-muted">Check spam if you don&apos;t see it.</p>
      </div>
      <div className="notice flex items-center justify-between gap-3">
        <span className="text-muted">Opening it on your phone? It should show this code:</span>
        <span className="text-xl font-semibold tracking-[0.15em] tabular-nums">{matchCode(pending.id)}</span>
      </div>
      <p className="flex items-center gap-2 text-sm text-muted">
        <span className="size-2 animate-pulse rounded-full bg-navy" aria-hidden />
        Waiting for you to open the link… this page will continue on its own.
      </p>
      <button type="button" className="btn-secondary w-full" disabled={resendIn > 0 || resending} onClick={onResend}>
        {resending ? "Sending…" : resendIn > 0 ? `Resend link in ${resendIn}s` : "Resend link"}
      </button>
      <button type="button" className="btn-ghost w-full" onClick={onReset}>
        Use a different email
      </button>
    </div>
  );
}

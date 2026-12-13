"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { PENDING_EVENT, savePending, useResendCountdown } from "@/components/SendLink";
import { DUKE_EMAIL_RE } from "@/lib/duke";
import { parsePending, readPendingRaw, type PendingLogin } from "@/lib/login";
import { isSignedIn, startLogin } from "./actions";

interface Props {
  next: string;
  initialError?: string;
  /** Local-dev test addresses that may sign in too (always empty in production). */
  testEmails?: string[];
}

// The sign-in we're waiting on lives in localStorage, so a refresh keeps
// waiting and the link page (same browser) can tell this tab it signed in.
function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(PENDING_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(PENDING_EVENT, cb);
  };
}

export default function LoginForm({ next, initialError, testEmails = [] }: Props) {
  const raw = useSyncExternalStore(subscribe, readPendingRaw, () => null);
  const pending = parsePending(raw);
  const [error, setError] = useState(initialError);
  const [sending, startSending] = useTransition();

  const send = useCallback(
    (email: string) => {
      setError(undefined);
      startSending(async () => {
        const r = await startLogin(email, next);
        if (!r.ok) {
          savePending(null);
          setError(r.error);
          return;
        }
        savePending({ email: r.email, next, sentAt: Date.now() });
      });
    },
    [next],
  );

  if (pending) {
    return (
      <Waiting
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

/**
 * "Check your inbox". If the link is opened in this same browser, the link
 * page marks the stored entry signed in; this tab sees that (storage event)
 * and continues. It also re-checks whenever you come back to the tab.
 */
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
  const resendIn = useResendCountdown(pending.sentAt);
  const busy = useRef(false);

  const check = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (await isSignedIn()) {
        savePending(null);
        window.location.replace(pending.next); // full load so the page sees the new session
      } else if (pending.signedIn) {
        savePending(null); // left over from an earlier sign-in; start fresh
      }
    } catch {
      // offline for a moment: the next focus will try again
    } finally {
      busy.current = false;
    }
  }, [pending.next, pending.signedIn]);

  useEffect(() => {
    void check(); // on load (e.g. after a refresh) and when the link page signs in
  }, [check]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  if (pending.signedIn) return <p className="text-muted">Signing you in…</p>;

  return (
    <div className="space-y-5" aria-live="polite">
      <div className="space-y-2">
        <p className="text-lg font-semibold">Link sent</p>
        <p className="text-muted">
          Check your Duke inbox for a sign-in link. It can take up to 2 minutes (check Junk too).
        </p>
        <p className="text-sm text-muted">
          Sent to <span className="font-semibold text-ink">{pending.email}</span>.
        </p>
      </div>
      <button type="button" className="btn-secondary w-full" disabled={resendIn > 0 || resending} onClick={onResend}>
        {resending ? "Sending…" : resendIn > 0 ? `Send a new link in ${resendIn}s` : "Send a new link"}
      </button>
      <button type="button" className="btn-ghost w-full" onClick={onReset}>
        Use a different email
      </button>
    </div>
  );
}

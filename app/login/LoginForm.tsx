"use client";

import { useActionState, useState } from "react";
import { MailCheck } from "lucide-react";
import { DUKE_EMAIL_RE } from "@/lib/duke";
import { sendCode, verifyCode, type LoginState } from "./actions";

interface Props {
  next: string;
  initialError?: string;
  /** Local-dev test addresses that may sign in too (always empty in production). */
  testEmails?: string[];
}

/** Remounting the inner form (new key) resets it to the email step. */
export default function LoginForm(props: Props) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Inner
      key={attempt}
      next={props.next}
      testEmails={props.testEmails}
      initialError={attempt === 0 ? props.initialError : undefined}
      onRestart={() => setAttempt((n) => n + 1)}
    />
  );
}

function Inner({ next, initialError, testEmails = [], onRestart }: Props & { onRestart: () => void }) {
  const [sendState, sendAction, sending] = useActionState<LoginState, FormData>(sendCode, {
    step: "email",
    error: initialError,
  });
  const [verifyState, verifyAction, verifying] = useActionState<LoginState, FormData>(verifyCode, { step: "code" });
  const [email, setEmail] = useState("");
  const onCodeStep = sendState.step === "code";
  const isTestEmail = testEmails.includes(email.trim().toLowerCase());
  const looksDuke = DUKE_EMAIL_RE.test(email.trim().toLowerCase()) || isTestEmail;

  if (!onCodeStep) {
    return (
      <form action={sendAction} className="space-y-4">
        <input type="hidden" name="next" value={next} />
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
          {email.includes("@") && !looksDuke && (
            <p className="mt-2 text-sm text-danger">Only @duke.edu addresses can sign in.</p>
          )}
        </div>
        {sendState.error && <p className="error">{sendState.error}</p>}
        <button className="btn-primary w-full" disabled={sending || !looksDuke}>
          {sending ? "Sending…" : "Email me a code"}
        </button>
      </form>
    );
  }

  return (
    <form action={verifyAction} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="email" value={sendState.email} />
      <div className="space-y-1">
        <p className="flex items-center gap-2 text-lg font-bold text-navy">
          <MailCheck className="size-5 shrink-0" strokeWidth={2} aria-hidden />
          Check your Duke email
        </p>
        <p className="text-sm text-muted">
          {sendState.message} It can take a minute. Check spam if you don&apos;t see it.
        </p>
      </div>
      <div>
        <label htmlFor="code" className="label">
          Sign-in code
        </label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,12}"
          maxLength={12}
          required
          autoFocus
          placeholder="123456"
          className="field data text-center text-2xl tracking-[0.4em]"
        />
      </div>
      {verifyState.error && <p className="error">{verifyState.error}</p>}
      <button className="btn-primary w-full" disabled={verifying}>
        {verifying ? "Checking…" : "Sign in"}
      </button>
      <button type="button" className="btn-ghost w-full" onClick={onRestart}>
        Use a different email / send a new code
      </button>
    </form>
  );
}

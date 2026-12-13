"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { adoptGuestSession } from "./actions";

/** A plain-English lead-in where we know the cause; the real error is always shown too. */
function hint(message: string): string | undefined {
  if (/anonymous sign-ins are disabled/i.test(message)) return "Guest accounts aren't turned on yet (Supabase: Allow anonymous sign-ins).";
  if (/rate limit|too many/i.test(message)) return "Too many new accounts from this network right now. Try again in a little while.";
  if (/database error/i.test(message)) return "The database refused the new guest account. Check the Supabase Auth logs.";
  return undefined;
}

/** Turn whatever was thrown (AuthError, Error, string) into "message (status, code)". */
function describe(e: unknown): string {
  if (e && typeof e === "object") {
    const { message, status, code } = e as { message?: unknown; status?: unknown; code?: unknown };
    const extra = [status, code].filter((v) => v !== undefined && v !== null && v !== "").join(", ");
    return `${typeof message === "string" && message ? message : String(e)}${extra ? ` (${extra})` : ""}`;
  }
  return String(e);
}

/** Silently makes a guest account, then continues to profile setup. */
export default function StartGuest({ then, loginNext }: { then: string; loginNext: string }) {
  const [error, setError] = useState<{ hint?: string; detail: string }>();
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
        if (!url || !key) throw new Error("Supabase isn't configured.");
        // No storage here: the server keeps the session in httpOnly cookies.
        const supabase = createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        });
        const { data, error } = await supabase.auth.signInAnonymously();
        if (error) throw error;
        if (!data.session) throw new Error("Supabase returned no session for the guest account.");
        const r = await adoptGuestSession(data.session.access_token, data.session.refresh_token);
        if (!r.ok) throw new Error(r.error);
        window.location.replace(then); // full load so the server sees the new cookies
      } catch (e) {
        const detail = describe(e);
        console.error("Guest sign-in failed:", e);
        setError({ hint: hint(detail), detail });
      }
    })();
  }, [then]);

  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="title">Let&apos;s try that again</h1>
        <div className="error space-y-1">
          <p>{error.hint ?? "We couldn't create your guest account."}</p>
          <p className="font-mono text-xs break-words">Error: {error.detail}</p>
        </div>
        <button className="btn-primary w-full" onClick={() => window.location.reload()}>
          Try again
        </button>
        <Link href={`/login?next=${encodeURIComponent(loginNext)}`} className="btn-secondary w-full">
          Sign in with your Duke email instead
        </Link>
      </div>
    );
  }
  return (
    <p className="text-muted" aria-live="polite">
      Getting you set up…
    </p>
  );
}

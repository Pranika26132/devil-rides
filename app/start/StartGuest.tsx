"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { adoptGuestSession } from "./actions";

function friendly(message: string): string {
  if (/anonymous sign-ins are disabled/i.test(message)) return "Guest accounts aren't turned on yet.";
  if (/rate limit|too many/i.test(message)) return "Too many new accounts from this network right now. Try again in a little while.";
  return "Something went wrong getting you started.";
}

/** Silently makes a guest account, then continues to profile setup. */
export default function StartGuest({ then, loginNext }: { then: string; loginNext: string }) {
  const [error, setError] = useState<string>();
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
        if (error || !data.session) throw new Error(error?.message ?? "No session");
        const r = await adoptGuestSession(data.session.access_token, data.session.refresh_token);
        if (!r.ok) throw new Error(r.error);
        window.location.replace(then); // full load so the server sees the new cookies
      } catch (e) {
        setError(friendly(e instanceof Error ? e.message : String(e)));
      }
    })();
  }, [then]);

  if (error) {
    return (
      <div className="space-y-4">
        <h1 className="title">Let&apos;s try that again</h1>
        <p className="error">{error}</p>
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

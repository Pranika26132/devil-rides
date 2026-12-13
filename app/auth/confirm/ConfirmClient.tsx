"use client";

import { useState, useTransition } from "react";
import SendLink from "@/components/SendLink";
import { parsePending, readPendingRaw, writePendingRaw } from "@/lib/login";
import { confirmSignIn } from "./actions";

/**
 * The page the email link opens. Nothing happens until "Sign in" is tapped,
 * because Duke's email scanner opens links on its own. Tapping signs in this
 * device and goes back to where you were. If this browser has a tab waiting
 * on the sign-in, that tab continues too.
 */
export default function ConfirmClient({
  tokenHash,
  type,
  next,
}: {
  tokenHash: string;
  type: string;
  /** Where the link says to go after signing in. */
  next?: string;
}) {
  const [busy, start] = useTransition();
  const [failed, setFailed] = useState<{ error: string; email: string; destination: string }>();

  // Read at tap time (not during render) so the server and first paint match.
  const waiting = () => parsePending(readPendingRaw());
  const destinationFor = (mine: ReturnType<typeof waiting>) => mine?.next ?? next ?? "/my";

  const signIn = () =>
    start(async () => {
      const mine = waiting();
      const destination = destinationFor(mine);
      const r = await confirmSignIn(tokenHash, type);
      if (!r.ok) {
        setFailed({ error: r.error, email: mine?.email ?? "", destination });
        return;
      }
      // Tell the waiting tab in this browser (it listens for this change).
      if (mine) writePendingRaw(JSON.stringify({ ...mine, signedIn: true }));
      window.location.replace(destination);
    });

  if (!tokenHash || failed) {
    return (
      <div className="space-y-4">
        <h1 className="title">Sign in to Devil Rides</h1>
        <p className="error">
          {failed?.error ?? "This sign-in link is incomplete."} Enter your Duke email to get a new one.
        </p>
        <SendLink next={failed?.destination ?? next ?? "/my"} defaultEmail={failed?.email ?? ""} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h1 className="title">Sign in to Devil Rides</h1>
      <p className="text-muted">Tap the button to sign in on this device.</p>
      <button className="btn-primary w-full" disabled={busy} onClick={signIn}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </div>
  );
}

"use client";

import { useState, useSyncExternalStore, useTransition } from "react";
import { AUTH_CHANNEL, matchCode, parsePending, readPendingRaw, writePendingRaw } from "@/lib/login";
import { approveOtherDevice, confirmHere } from "./actions";

const subscribe = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

/**
 * The page the email link opens. Nothing happens until a button is tapped,
 * because Duke's email scanner opens links on its own.
 *  - Same browser that asked (its request is in localStorage): sign in here,
 *    and tell the waiting tab.
 *  - Another device: approve the sign-in on the waiting device, or sign in here instead.
 */
export default function ConfirmClient({
  id,
  tokenHash,
  type,
  next,
}: {
  id?: string;
  tokenHash: string;
  type: string;
  /** Where to go after signing in, if the link says (otherwise: where you started, or /my). */
  next?: string;
}) {
  const raw = useSyncExternalStore(subscribe, readPendingRaw, () => undefined);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [approved, setApproved] = useState(false);

  if (raw === undefined) return <p className="text-muted">Loading…</p>; // server render / first paint
  const mine = parsePending(raw);
  const sameBrowser = !!mine && (!id || mine.id === id);

  const signInHere = (next: string) =>
    start(async () => {
      setError(undefined);
      const r = await confirmHere(tokenHash, type);
      if (!r.ok) return setError(r.error);
      if (sameBrowser) {
        writePendingRaw(null);
        if (typeof BroadcastChannel !== "undefined") {
          const ch = new BroadcastChannel(AUTH_CHANNEL);
          ch.postMessage("signed-in");
          ch.close();
        }
      }
      window.location.replace(next);
    });

  if (!tokenHash) {
    return (
      <div className="space-y-4">
        <p className="error">This sign-in link is incomplete. Send yourself a new one.</p>
        <a href="/login" className="btn-primary w-full">
          Back to sign in
        </a>
      </div>
    );
  }

  if (approved) {
    return (
      <div className="space-y-2">
        <h1 className="title">Approved</h1>
        <p className="text-muted">Your other device will sign in within a few seconds. You can close this page.</p>
      </div>
    );
  }

  if (sameBrowser || !id) {
    // Back to where you were: the page you started signing in from (saved in
    // this browser), else the link's ?next=, else My Rides.
    const destination = mine?.next ?? next ?? "/my";
    return (
      <div className="space-y-4">
        <h1 className="title">Sign in to Devil Rides</h1>
        {error ? (
          <>
            <p className="error">{error}</p>
            <a href={`/login?next=${encodeURIComponent(destination)}`} className="btn-primary w-full">
              Send a new link
            </a>
          </>
        ) : (
          <>
            <p className="text-muted">Tap the button to finish signing in.</p>
            <button className="btn-primary w-full" disabled={pending} onClick={() => signInHere(destination)}>
              {pending ? "Signing in…" : "Sign in"}
            </button>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <h1 className="title">Sign in on your other device?</h1>
        <p className="text-muted">
          You started signing in on another computer or phone. Approve only if it shows this code:
        </p>
        <p className="notice text-center text-3xl font-semibold tracking-[0.2em] tabular-nums">{matchCode(id)}</p>
      </div>
      {error && <p className="error">{error}</p>}
      <button
        className="btn-primary w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(undefined);
            const r = await approveOtherDevice(id, tokenHash, type);
            if (r.ok) setApproved(true);
            else setError(r.error);
          })
        }
      >
        {pending ? "Approving…" : "Approve sign-in on your other device"}
      </button>
      <button className="btn-secondary w-full" disabled={pending} onClick={() => signInHere("/my")}>
        Sign in on this phone instead
      </button>
      <p className="text-sm text-muted">The link works once, so pick one.</p>
    </div>
  );
}

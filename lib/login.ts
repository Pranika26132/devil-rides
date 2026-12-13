// Sign-in helpers shared by the login page, the link page and tests.

/** How long a sign-in link works (set the same in Supabase: Email OTP Expiration). */
export const LINK_TTL_MS = 60 * 60_000;
/** The waiting screen unlocks "Send a new link" after this long. */
export const RESEND_AFTER_MS = 60_000;
/** localStorage key: the sign-in this browser is waiting on. */
export const PENDING_KEY = "devilrides.pendingLogin";

export interface PendingLogin {
  email: string;
  /** Where to go after signing in. */
  next: string;
  sentAt: number;
  /** Set by the link page when it signs this browser in; the waiting tab then continues. */
  signedIn?: boolean;
}

/** Parse the stored entry; null if missing, malformed or older than the link lifetime. */
export function parsePending(raw: string | null, now = Date.now()): PendingLogin | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PendingLogin>;
    if (typeof p.email !== "string" || typeof p.sentAt !== "number" || p.sentAt + LINK_TTL_MS <= now) return null;
    return {
      email: p.email,
      next: typeof p.next === "string" && p.next.startsWith("/") && !p.next.startsWith("//") ? p.next : "/my",
      sentAt: p.sentAt,
      ...(p.signedIn ? { signedIn: true } : {}),
    };
  } catch {
    return null;
  }
}

/** "/rides?x=1" → URL-safe path segment, so the link can carry where you were. */
export function encodeNext(next: string): string {
  const bytes = new TextEncoder().encode(next);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Inverse of encodeNext; undefined unless it decodes to a same-site path. */
export function decodeNext(segment: string): string | undefined {
  try {
    const bin = atob(segment.replace(/-/g, "+").replace(/_/g, "/"));
    const next = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : undefined;
  } catch {
    return undefined;
  }
}

/** localStorage can throw (blocked storage, some private modes): fail soft. */
export function readPendingRaw(): string | null {
  try {
    return localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
}
export function writePendingRaw(value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(PENDING_KEY);
    else localStorage.setItem(PENDING_KEY, value);
  } catch {
    // Without storage the waiting tab can't be told directly; it still
    // re-checks when you come back to it.
  }
}

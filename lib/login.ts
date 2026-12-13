// Cross-device sign-in: shared by the login page, the confirm page and tests.

/** Requests expire after this long (matches the database default). */
export const LOGIN_TTL_MS = 10 * 60_000;
/** The waiting screen offers "Resend" after this long. */
export const RESEND_AFTER_MS = 60_000;
/** How often the waiting browser checks whether it's been approved. */
export const POLL_MS = 2_500;
/** localStorage key for the pending request in the browser that started it. */
export const PENDING_KEY = "devilrides.pendingLogin";
/** BroadcastChannel name: the confirm tab tells the waiting tab it signed in. */
export const AUTH_CHANNEL = "devilrides.auth";

export interface PendingLogin {
  id: string;
  /** Random secret; only its hash is stored on the server. */
  secret: string;
  email: string;
  next: string;
  expiresAt: number;
}

/** Parse the stored pending request; null if missing, malformed or expired. */
export function parsePending(raw: string | null, now = Date.now()): PendingLogin | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<PendingLogin>;
    if (typeof p.id !== "string" || typeof p.secret !== "string" || typeof p.email !== "string") return null;
    if (typeof p.expiresAt !== "number" || p.expiresAt <= now) return null;
    return { id: p.id, secret: p.secret, email: p.email, next: typeof p.next === "string" ? p.next : "/my", expiresAt: p.expiresAt };
  } catch {
    return null;
  }
}

/**
 * 4-digit code shown on both the waiting screen and the link page, so you only
 * approve the request you started. Derived from the request id.
 */
export function matchCode(id: string): string {
  const hex = id.replace(/[^0-9a-f]/gi, "");
  let h = 0;
  for (const ch of hex) h = (h * 31 + parseInt(ch, 16)) % 1_000_000_007;
  return String(h % 10_000).padStart(4, "0");
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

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
    // Without storage, the waiting tab can't be found from the link page;
    // the other-device approval still works because this tab keeps the secret in memory.
  }
}

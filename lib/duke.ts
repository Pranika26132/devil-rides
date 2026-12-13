// The @duke.edu rule, shared by the sign-in form and the server.
// (The database enforces the same rule with a trigger on auth.users.)
export const DUKE_EMAIL_RE = /^[a-z0-9._%+-]+@duke\.edu$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isDukeEmail(email: string | null | undefined): boolean {
  return !!email && DUKE_EMAIL_RE.test(normalizeEmail(email));
}

/**
 * Local-development test accounts (e.g. a Gmail you own), from TEST_EMAILS in
 * .env.local. Ignored in production builds, so setting it on Vercel does nothing.
 * The database must also list the address in public.test_emails (see
 * supabase/migrations/20261212010000_test_emails.sql).
 */
export function testEmails(): string[] {
  if (process.env.NODE_ENV === "production") return [];
  return (process.env.TEST_EMAILS ?? "")
    .split(",")
    .map((e) => normalizeEmail(e))
    .filter(Boolean);
}

/** Who may sign in: any @duke.edu address, plus test emails in local dev. Server only. */
export function isAllowedEmail(email: string | null | undefined): boolean {
  return isDukeEmail(email) || (!!email && testEmails().includes(normalizeEmail(email)));
}

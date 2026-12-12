// The @duke.edu rule, shared by the sign-in form and the server.
// (The database enforces the same rule with a trigger on auth.users.)
export const DUKE_EMAIL_RE = /^[a-z0-9._%+-]+@duke\.edu$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isDukeEmail(email: string | null | undefined): boolean {
  return !!email && DUKE_EMAIL_RE.test(normalizeEmail(email));
}

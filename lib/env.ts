// Central place to read environment variables, with friendly errors.
import { PRODUCTION_URL } from "./config";

function required(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`);
  }
  return value;
}

export const supabaseUrl = () =>
  required("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);

export const supabasePublishableKey = () =>
  required(
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );

export const supabaseSecretKey = () =>
  required("SUPABASE_SECRET_KEY", process.env.SUPABASE_SECRET_KEY);

/**
 * Base URL for links in sign-in emails.
 * - Vercel production: always PRODUCTION_URL (https://devilrides.app), whatever
 *   NEXT_PUBLIC_SITE_URL says, so a stale env var can't send people elsewhere.
 * - Vercel preview deploys: NEXT_PUBLIC_SITE_URL if set, else the preview URL.
 * - Local: NEXT_PUBLIC_SITE_URL, else http://localhost:3000.
 */
export function siteUrl(): string {
  if (process.env.VERCEL_ENV === "production") return PRODUCTION_URL;
  const url =
    process.env.NEXT_PUBLIC_SITE_URL ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  return url.replace(/\/$/, "");
}

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && adminEmails().includes(email.toLowerCase());
}

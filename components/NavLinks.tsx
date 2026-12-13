"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP_NAME } from "@/lib/config";
import { signOut } from "@/app/login/actions";

const TABS = [
  { href: "/", label: "Find a Ride", match: (p: string) => p === "/" || p.startsWith("/trip") || p.startsWith("/rides") },
  { href: "/my", label: "My Rides", match: (p: string) => p.startsWith("/my") || p.startsWith("/profile") },
];

/** Top nav. On phones the tabs drop to their own row under the wordmark. */
export default function NavBar({ signedIn, guest = false }: { signedIn: boolean; guest?: boolean }) {
  const path = usePathname();
  const tabs = (
    <ul className="flex h-full gap-6">
      {TABS.map((t) => {
        const active = t.match(path);
        return (
          <li key={t.href} className="h-full">
            <Link
              href={t.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex h-full items-center border-b-2 text-[15px] font-semibold transition-colors ${
                active ? "border-navy text-navy" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {t.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
  return (
    <header className="border-b border-line bg-white">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-8 px-4">
        <Link href="/" className="text-xl font-bold tracking-[-0.01em] text-navy">
          {APP_NAME}
        </Link>
        <nav aria-label="Main" className="hidden h-full sm:block">
          {tabs}
        </nav>
        <div className="ml-auto">
          {guest ? (
            <Link href="/verify" className="text-[15px] font-semibold text-navy underline underline-offset-4 hover:text-navy-hover">
              Verify email
            </Link>
          ) : signedIn ? (
            <form action={signOut}>
              <button className="text-[15px] text-navy underline underline-offset-4 hover:text-navy-hover">Log Out</button>
            </form>
          ) : (
            <Link href="/login" className="text-[15px] text-navy underline underline-offset-4 hover:text-navy-hover">
              Log In
            </Link>
          )}
        </div>
      </div>
      <nav aria-label="Main" className="h-11 border-t border-line px-4 sm:hidden">
        {tabs}
      </nav>
    </header>
  );
}

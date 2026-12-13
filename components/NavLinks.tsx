"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export default function NavLinks() {
  const path = usePathname();
  const link = (href: string, label: string) => {
    const active = path.startsWith(href);
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`inline-flex h-10 items-center px-2.5 text-[15px] ${active ? "font-medium text-ink" : "text-muted hover:text-ink"}`}
      >
        {label}
      </Link>
    );
  };
  return (
    <div className="flex items-center">
      {link("/my", "My rides")}
      {link("/profile", "Profile")}
    </div>
  );
}

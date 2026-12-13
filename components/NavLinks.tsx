"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserRound } from "lucide-react";

export default function NavLinks() {
  const path = usePathname();
  const onMy = path.startsWith("/my");
  const onProfile = path.startsWith("/profile");
  const base = "inline-flex h-10 items-center rounded-[8px] px-3 text-sm font-semibold transition-colors";
  return (
    <div className="flex items-center gap-1">
      <Link
        href="/my"
        aria-current={onMy ? "page" : undefined}
        className={`${base} ${onMy ? "bg-board/10 text-board" : "text-board-muted hover:text-board"}`}
      >
        My rides
      </Link>
      <Link
        href="/profile"
        aria-label="Profile"
        aria-current={onProfile ? "page" : undefined}
        className={`${base} ${onProfile ? "bg-board/10 text-board" : "text-board-muted hover:text-board"}`}
      >
        <UserRound className="size-5" strokeWidth={1.9} aria-hidden />
      </Link>
    </div>
  );
}

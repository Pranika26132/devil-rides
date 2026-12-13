"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { X } from "lucide-react";
import { VERIFY_BANNER_COOKIE, VERIFY_BANNER_SNOOZE_DAYS } from "@/lib/constants";

// Pages where the banner would be in the way (or is the point of the page).
const HIDE_ON = ["/verify", "/start", "/auth", "/login"];

/** Shown to guests: push them to verify, but let them dismiss it for a few days. */
export default function VerifyBanner() {
  const path = usePathname();
  const [hidden, setHidden] = useState(false);
  if (hidden || HIDE_ON.some((p) => path.startsWith(p))) return null;

  const dismiss = () => {
    document.cookie = `${VERIFY_BANNER_COOKIE}=1; path=/; max-age=${VERIFY_BANNER_SNOOZE_DAYS * 86400}; samesite=lax`;
    setHidden(true);
  };

  return (
    <div role="region" aria-label="Verify your Duke email" className="bg-amber text-navy">
      <div className="mx-auto flex max-w-2xl items-start gap-3 px-4 py-4">
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-[15px] font-semibold leading-snug">
            Verify your Duke email so others know you&apos;re a Duke student. Riders are much more likely to join verified
            rides.
          </p>
          <Link href={`/verify?next=${encodeURIComponent(path)}`} className="btn-primary inline-flex px-5">
            Verify now
          </Link>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="-mr-2 grid size-10 shrink-0 place-items-center rounded-md hover:bg-navy/10"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

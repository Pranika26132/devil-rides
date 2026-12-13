import { ArrowRight } from "lucide-react";
import { CAMPUS, type Destination, type Direction } from "@/lib/destinations";
import type { StatusTone } from "@/lib/matching";
import { boardTime } from "@/lib/time";

/** "DUKE → RDU" (or "RDU → DUKE" for return trips), in board type. */
export function RouteCode({
  destination,
  direction,
  className = "",
}: {
  destination: Pick<Destination, "code" | "name">;
  direction: Direction;
  className?: string;
}) {
  const [from, to] = direction === "from" ? [destination.code, CAMPUS.code] : [CAMPUS.code, destination.code];
  return (
    <span
      className={`data inline-flex items-center gap-1.5 font-semibold tracking-[0.04em] ${className}`}
      aria-label={direction === "from" ? `${destination.name} to Duke` : `Duke to ${destination.name}`}
    >
      <span aria-hidden>{from}</span>
      <ArrowRight className="size-[0.95em] shrink-0 opacity-70" strokeWidth={2.25} aria-hidden />
      <span aria-hidden>{to}</span>
    </span>
  );
}

/** "8:05" with a small "AM", aligned on tabular figures. */
export function BoardTime({ date, className = "" }: { date: Date; className?: string }) {
  const { hm, ap } = boardTime(date);
  return (
    <span className={`data inline-flex items-baseline gap-1 ${className}`}>
      <span className="font-semibold">{hm}</span>
      <span className="text-[0.5em] font-semibold tracking-[0.06em] opacity-75">{ap}</span>
    </span>
  );
}

const TONE_CLASS: Record<StatusTone | "full" | "paper", string> = {
  fits: "status-fits",
  near: "status-near",
  far: "status-far",
  warn: "status-warn",
  full: "status-far",
  paper: "status-paper",
};

export function StatusChip({ tone, children }: { tone: StatusTone | "full" | "paper"; children: React.ReactNode }) {
  return <span className={TONE_CLASS[tone]}>{children}</span>;
}

import { CAMPUS, type Destination, type Direction } from "@/lib/destinations";
import type { StatusTone } from "@/lib/matching";
import { formatTime } from "@/lib/time";

/** "Duke → RDU" (or "RDU → Duke" for return trips). */
export function RouteLabel({ destination, direction }: { destination: Pick<Destination, "shortName">; direction: Direction }) {
  const duke = CAMPUS.name.replace(" University", "");
  return <>{direction === "from" ? `${destination.shortName} → ${duke}` : `${duke} → ${destination.shortName}`}</>;
}

/** "8:05 AM" with tabular figures. */
export function RideTime({ date, className = "" }: { date: Date; className?: string }) {
  const t = formatTime(date);
  return <span className={`tabular-nums ${className}`}>{`${t.slice(0, -2)} ${t.slice(-2).toUpperCase()}`}</span>;
}

const TONE_CLASS: Record<StatusTone, string> = {
  good: "text-accent font-medium",
  neutral: "text-muted",
  warn: "text-danger",
};

export function StatusText({ tone, children }: { tone: StatusTone; children: React.ReactNode }) {
  return <span className={TONE_CLASS[tone]}>{children}</span>;
}

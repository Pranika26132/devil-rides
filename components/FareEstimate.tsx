import type { Destination, Direction } from "@/lib/destinations";
import { CAPACITY_STANDARD } from "@/lib/constants";
import { splitFare } from "@/lib/matching";

/**
 * "Duke → RDU: up to ~$40 total with tip (usually cheaper on Lyft).
 *  Split 3 ways ≈ $13 each. With one more person: ≈ $10 each."
 */
export default function FareEstimate({
  destination,
  people,
  capacity,
  direction = "to",
}: {
  destination: Destination;
  people: number;
  capacity?: number;
  direction?: Direction;
}) {
  const { maxTotal, minTotal, note } = destination.fare;
  const range = minTotal ? `~$${minTotal}–${maxTotal}` : `up to ~$${maxTotal}`;
  const canAddOne = capacity === undefined || people < capacity;
  return (
    <div className="text-sm">
      <p>
        <span className="font-semibold">
          {direction === "from" ? `${destination.shortName} → Duke` : `Duke → ${destination.shortName}`}:
        </span> {range} total with tip
        {note && <span className="text-muted"> ({note})</span>}.
      </p>
      {people >= 2 ? (
        <p className="mt-0.5">
          Split {people} ways ≈ <span className="font-bold text-duke-navy">${splitFare(maxTotal, people)} each</span>.
          {canAddOne && <> With one more person: ≈ ${splitFare(maxTotal, people + 1)} each.</>}
        </p>
      ) : (
        canAddOne && <p className="mt-0.5">With one more person: ≈ ${splitFare(maxTotal, 2)} each.</p>
      )}
      {people > CAPACITY_STANDARD && (
        <p className="mt-0.5 font-medium text-amber-800">With {people} people you&apos;ll need an XL, which costs more than this.</p>
      )}
      <p className="mt-0.5 text-xs text-muted">Estimate only. Check the apps for the real price.</p>
    </div>
  );
}

import { RouteLabel } from "@/components/ride-bits";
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
    <div className="space-y-1.5 text-[15px]">
      <p className="text-muted">
        <RouteLabel destination={destination} direction={direction} />: {range} total with tip
        {note && <> ({note})</>}.
      </p>
      {people >= 2 ? (
        <p>
          Split {people} ways: <span className="font-medium">≈${splitFare(maxTotal, people)}</span> each
          {canAddOne && (
            <span className="block text-muted">
              With one more person: <span>≈${splitFare(maxTotal, people + 1)}</span> each
            </span>
          )}
        </p>
      ) : (
        canAddOne && (
          <p>
            With one more person: <span className="font-medium">≈${splitFare(maxTotal, 2)}</span> each
          </p>
        )
      )}
      {people > CAPACITY_STANDARD && (
        <p className="text-danger">With {people} people you&apos;ll need an XL, which costs more than this.</p>
      )}
      <p className="text-sm text-muted">
        Estimate only. Check the apps for the real price.
      </p>
    </div>
  );
}

import { ArrowUpRight } from "lucide-react";
import { priceLinks } from "@/lib/deeplinks";
import type { Destination, Direction } from "@/lib/destinations";

export default function PriceButtons({ destination, direction = "to" }: { destination: Destination; direction?: Direction }) {
  const { uber, lyft } = priceLinks(destination, direction);
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={uber} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm">
        Uber price
        <ArrowUpRight className="size-4" aria-hidden />
      </a>
      <a href={lyft} target="_blank" rel="noopener noreferrer" className="btn-secondary text-sm">
        Lyft price
        <ArrowUpRight className="size-4" aria-hidden />
      </a>
    </div>
  );
}

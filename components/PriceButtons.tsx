import { priceLinks } from "@/lib/deeplinks";
import type { Destination, Direction } from "@/lib/destinations";

export default function PriceButtons({ destination, direction = "to" }: { destination: Destination; direction?: Direction }) {
  const { uber, lyft } = priceLinks(destination, direction);
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={uber} target="_blank" rel="noopener noreferrer" className="btn border border-black bg-black text-sm text-white">
        Check Uber price
      </a>
      <a href={lyft} target="_blank" rel="noopener noreferrer" className="btn bg-[#ff00bf] text-sm text-white">
        Check Lyft price
      </a>
    </div>
  );
}

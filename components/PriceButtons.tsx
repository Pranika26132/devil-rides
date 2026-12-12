import { priceLinks } from "@/lib/deeplinks";
import type { Destination, PickupSpot } from "@/lib/destinations";

export default function PriceButtons({ pickup, destination }: { pickup: PickupSpot; destination: Destination }) {
  const { uber, lyft } = priceLinks(pickup, destination);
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

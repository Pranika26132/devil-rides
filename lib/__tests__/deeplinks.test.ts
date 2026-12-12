import { describe, expect, it } from "vitest";
import { getDestination, getPickupSpot } from "../destinations";
import { priceLinks } from "../deeplinks";

describe("price deep links", () => {
  const rdu = getDestination("rdu")!;

  it("builds an Uber universal link with pickup and dropoff", () => {
    const { uber } = priceLinks(getPickupSpot("west")!, rdu);
    const url = new URL(uber);
    expect(url.origin + url.pathname).toBe("https://m.uber.com/ul/");
    expect(url.searchParams.get("action")).toBe("setPickup");
    expect(url.searchParams.get("pickup[latitude]")).toBe("36.0007");
    expect(url.searchParams.get("dropoff[longitude]")).toBe("-78.788");
    expect(url.searchParams.get("dropoff[nickname]")).toBe("RDU Airport");
    expect(url.searchParams.get("dropoff[formatted_address]")).toContain("Morrisville");
  });

  it("builds a Lyft link with pickup and destination", () => {
    const { lyft } = priceLinks(getPickupSpot("east")!, rdu);
    const url = new URL(lyft);
    expect(url.origin + url.pathname).toBe("https://ride.lyft.com/u");
    expect(url.searchParams.get("id")).toBe("lyft");
    expect(url.searchParams.get("pickup[latitude]")).toBe("36.0075");
    expect(url.searchParams.get("destination[latitude]")).toBe("35.8801");
  });

  it("uses the rider's current location for an 'Other' pickup", () => {
    const { uber, lyft } = priceLinks(getPickupSpot("other")!, rdu);
    expect(new URL(uber).searchParams.get("pickup")).toBe("my_location");
    expect(new URL(lyft).searchParams.has("pickup[latitude]")).toBe(false);
  });
});

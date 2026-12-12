import { describe, expect, it } from "vitest";
import { getDestination } from "../destinations";
import { priceLinks } from "../deeplinks";

describe("price deep links", () => {
  const rdu = getDestination("rdu")!;

  it("builds an Uber universal link: current location → destination", () => {
    const url = new URL(priceLinks(rdu).uber);
    expect(url.origin + url.pathname).toBe("https://m.uber.com/ul/");
    expect(url.searchParams.get("action")).toBe("setPickup");
    expect(url.searchParams.get("pickup")).toBe("my_location");
    expect(url.searchParams.get("dropoff[latitude]")).toBe("35.8801");
    expect(url.searchParams.get("dropoff[longitude]")).toBe("-78.788");
    expect(url.searchParams.get("dropoff[nickname]")).toBe("RDU Airport");
    expect(url.searchParams.get("dropoff[formatted_address]")).toContain("Morrisville");
  });

  it("builds a Lyft link with the destination", () => {
    const url = new URL(priceLinks(rdu).lyft);
    expect(url.origin + url.pathname).toBe("https://ride.lyft.com/u");
    expect(url.searchParams.get("id")).toBe("lyft");
    expect(url.searchParams.get("destination[latitude]")).toBe("35.8801");
    expect(url.searchParams.has("pickup[latitude]")).toBe(false);
  });
});

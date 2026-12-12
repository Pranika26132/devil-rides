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

  it("coming back: picks up at the airport and drops off at Duke", () => {
    const { uber, lyft } = priceLinks(rdu, "from");
    const u = new URL(uber);
    expect(u.searchParams.get("pickup[latitude]")).toBe("35.8801");
    expect(u.searchParams.get("pickup[nickname]")).toBe("RDU Airport");
    expect(u.searchParams.get("dropoff[nickname]")).toBe("Duke University");
    const l = new URL(lyft);
    expect(l.searchParams.get("pickup[latitude]")).toBe("35.8801");
    expect(l.searchParams.get("destination[latitude]")).toBe("36.0014");
  });
});

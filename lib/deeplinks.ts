// "Check real price" links. They open the Uber/Lyft app with pickup and dropoff
// prefilled when it's installed, and the mobile website otherwise. No API keys.
//
// Uber: universal link https://m.uber.com/ul/?action=setPickup&pickup[...]&dropoff[...]
//   (developer.uber.com deep-link docs; the FAQ notes dropoff[nickname] or
//   dropoff[formatted_address] must be set for the destination to show.)
//   If the app isn't installed, Uber sends the visitor to m.uber.com.
//   Uber's newer docs also show https://m.uber.com/looking?pickup={json}&drop={json}.
// Lyft: https://ride.lyft.com/u?id=lyft&pickup[latitude]=..&destination[latitude]=..
//   This is the web URL Lyft's own iOS SDK builds (LyftDeepLink.swift). It works in a
//   browser without the app installed.

import type { Destination, PickupSpot } from "./destinations";

interface Place {
  lat: number | null;
  lng: number | null;
  name: string;
  address?: string;
}

function qs(params: [string, string | number][]): string {
  // Keep the [ ] readable; both apps accept them encoded or not.
  return params.map(([k, v]) => `${encodeURIComponent(k).replace(/%5B/g, "[").replace(/%5D/g, "]")}=${encodeURIComponent(String(v))}`).join("&");
}

export function uberLink(pickup: Place, dropoff: Place): string {
  const p: [string, string | number][] = [["action", "setPickup"]];
  if (pickup.lat !== null && pickup.lng !== null) {
    p.push(["pickup[latitude]", pickup.lat], ["pickup[longitude]", pickup.lng], ["pickup[nickname]", pickup.name]);
  } else {
    p.push(["pickup", "my_location"]);
  }
  if (dropoff.lat !== null && dropoff.lng !== null) {
    p.push(["dropoff[latitude]", dropoff.lat], ["dropoff[longitude]", dropoff.lng]);
  }
  p.push(["dropoff[nickname]", dropoff.name]);
  if (dropoff.address) p.push(["dropoff[formatted_address]", dropoff.address]);
  return `https://m.uber.com/ul/?${qs(p)}`;
}

export function lyftLink(pickup: Place, dropoff: Place): string {
  const p: [string, string | number][] = [["id", "lyft"]];
  if (pickup.lat !== null && pickup.lng !== null) {
    p.push(["pickup[latitude]", pickup.lat], ["pickup[longitude]", pickup.lng]);
  }
  if (dropoff.lat !== null && dropoff.lng !== null) {
    p.push(["destination[latitude]", dropoff.lat], ["destination[longitude]", dropoff.lng]);
  }
  return `https://ride.lyft.com/u?${qs(p)}`;
}

export function priceLinks(pickup: PickupSpot, destination: Destination) {
  const from: Place = { lat: pickup.lat, lng: pickup.lng, name: pickup.name };
  const to: Place = { lat: destination.lat, lng: destination.lng, name: destination.name, address: destination.address };
  return { uber: uberLink(from, to), lyft: lyftLink(from, to) };
}

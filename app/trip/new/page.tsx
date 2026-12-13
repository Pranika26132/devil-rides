import type { Metadata } from "next";
import { getDestination } from "@/lib/destinations";
import TripForm from "./TripForm";

export const metadata: Metadata = { title: "New trip" };

export default async function NewTripPage({ searchParams }: PageProps<"/trip/new">) {
  const sp = await searchParams;
  const dir = sp.dir === "from" ? "from" : sp.dir === "to" ? "to" : undefined;
  // From the home page search card: skip straight to the time step.
  const dest = typeof sp.dest === "string" && getDestination(sp.dest) ? sp.dest : undefined;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : undefined;
  return <TripForm initialDirection={dir} initialDest={dir ? dest : undefined} initialDate={date} />;
}

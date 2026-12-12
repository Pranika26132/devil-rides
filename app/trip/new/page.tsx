import type { Metadata } from "next";
import TripForm from "./TripForm";

export const metadata: Metadata = { title: "New trip" };

export default async function NewTripPage({ searchParams }: PageProps<"/trip/new">) {
  const sp = await searchParams;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-duke-navy">Add your trip</h1>
        <p className="mt-1 text-muted">Heading out or coming back, we&apos;ll show you who&apos;s riding around the same time. No sign-in needed to look.</p>
      </div>
      <TripForm initialDirection={sp.dir === "from" ? "from" : "to"} />
    </div>
  );
}

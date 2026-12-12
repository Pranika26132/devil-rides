import type { Metadata } from "next";
import { requireProfile } from "@/lib/auth";
import TripForm from "./TripForm";

export const metadata: Metadata = { title: "New trip" };

export default async function NewTripPage() {
  await requireProfile("/trip/new");
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-duke-navy">Add your trip</h1>
        <p className="mt-1 text-muted">We&apos;ll show you who&apos;s leaving campus around the same time.</p>
      </div>
      <TripForm />
    </div>
  );
}

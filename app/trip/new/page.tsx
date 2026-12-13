import type { Metadata } from "next";
import TripForm from "./TripForm";

export const metadata: Metadata = { title: "New trip" };

export default async function NewTripPage({ searchParams }: PageProps<"/trip/new">) {
  const sp = await searchParams;
  const dir = sp.dir === "from" ? "from" : sp.dir === "to" ? "to" : undefined;
  return <TripForm initialDirection={dir} />;
}

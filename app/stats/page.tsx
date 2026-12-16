import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { isAdminEmail } from "@/lib/env";
import { groupSavings } from "@/lib/matching";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Stats", robots: { index: false } };

/** What the ride_stats() database function returns. */
interface RideStats {
  matched: number;
  groups: { destination: string; people: number; rides: number }[];
}

export default async function StatsPage() {
  const { user } = await requireUser("/stats");
  // Non-admins get a plain 404 so the page's existence isn't advertised.
  if (!isAdminEmail(user.email)) notFound();

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return <p className="error">Set SUPABASE_SECRET_KEY on the server to see stats.</p>;
  }

  const head = { count: "exact" as const, head: true };
  const [users, trips, { data: stats, error: statsError }, { data: reports }] = await Promise.all([
    admin.from("profiles").select("*", head),
    admin.from("trips").select("*", head),
    // Counted in the database from kept history, so it survives deleted trips and accounts.
    admin.rpc("ride_stats"),
    admin
      .from("reports")
      .select("id, reason, created_at, ride_id, reporter:profiles!reports_reporter_id_fkey(first_name), reported:profiles!reports_reported_user_id_fkey(first_name)")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const { matched, groups } = (stats ?? { matched: 0, groups: [] }) as RideStats;
  let ridesFormed = 0;
  let saved = 0;
  for (const g of groups) {
    ridesFormed += g.rides;
    saved += g.rides * groupSavings(getDestination(g.destination)?.fare.maxTotal ?? 0, g.people);
  }
  const fromHistory = (value: string) => (statsError ? "–" : value);

  const tiles: [string, string][] = [
    ["Signed-up users", String(users.count ?? 0)],
    ["Trips posted", String(trips.count ?? 0)],
    ["Rides formed (2+)", fromHistory(String(ridesFormed))],
    ["Students matched", fromHistory(String(matched))],
    ["Est. money saved", fromHistory(`$${saved.toLocaleString()}`)],
  ];

  type ReportRow = {
    id: string;
    reason: string;
    created_at: string;
    ride_id: string | null;
    reporter: { first_name: string } | null;
    reported: { first_name: string } | null;
  };

  return (
    <div className="space-y-6">
      <h1 className="title">Stats</h1>
      {statsError && (
        <p className="error">
          Ride numbers aren&apos;t available ({statsError.message}). Run supabase/migrations/20261216000000_keep_ride_history.sql in the
          Supabase SQL Editor.
        </p>
      )}
      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, value]) => (
          <div key={label} className="card">
            <p className="text-2xl font-medium tabular-nums">{value}</p>
            <p className="mt-1 text-sm text-muted">{label}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        Money saved = for each ride with n people, (n − 1) × the destination&apos;s max fare, using the most people the ride ever had.
        Ride numbers include past and cancelled rides and people who later left or deleted their account; test rides are left out.
        Users and trips are current totals, so those two drop when someone deletes theirs. Visitor counts are in Vercel Analytics.
      </p>

      <section className="space-y-3">
        <h2 className="text-base font-medium">Reports ({(reports ?? []).length})</h2>
        {(reports ?? []).length === 0 && <p className="text-sm text-muted">No reports.</p>}
        {((reports ?? []) as unknown as ReportRow[]).map((r) => (
          <div key={r.id} className="card space-y-1 text-sm">
            <p className="text-xs text-muted">
              {formatDateTime(new Date(r.created_at))} · from {r.reporter?.first_name ?? "deleted user"}
              {r.reported && <> · about {r.reported.first_name}</>}
              {r.ride_id && <> · ride {r.ride_id.slice(0, 8)}</>}
            </p>
            <p className="whitespace-pre-wrap">{r.reason}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

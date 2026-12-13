import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { isAdminEmail } from "@/lib/env";
import { groupSavings } from "@/lib/matching";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Stats", robots: { index: false } };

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
  const [users, trips, { data: members }, { data: rides }, { data: reports }] = await Promise.all([
    admin.from("profiles").select("*", head),
    admin.from("trips").select("*", head),
    admin.from("ride_members").select("ride_id, user_id").limit(50000),
    admin.from("rides").select("id, destination").limit(50000),
    admin
      .from("reports")
      .select("id, reason, created_at, ride_id, reporter:profiles!reports_reporter_id_fkey(first_name), reported:profiles!reports_reported_user_id_fkey(first_name)")
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  const byRide = new Map<string, string[]>();
  for (const m of members ?? []) byRide.set(m.ride_id, [...(byRide.get(m.ride_id) ?? []), m.user_id]);
  const destOf = new Map((rides ?? []).map((r) => [r.id, r.destination as string]));

  let ridesFormed = 0;
  let saved = 0;
  const matched = new Set<string>();
  for (const [rid, uids] of byRide) {
    if (uids.length < 2) continue;
    ridesFormed++;
    uids.forEach((u) => matched.add(u));
    const fare = getDestination(destOf.get(rid) ?? "")?.fare.maxTotal ?? 0;
    saved += groupSavings(fare, uids.length);
  }

  const tiles: [string, string][] = [
    ["Signed-up users", String(users.count ?? 0)],
    ["Trips posted", String(trips.count ?? 0)],
    ["Rides formed (2+)", String(ridesFormed)],
    ["Students matched", String(matched.size)],
    ["Est. money saved", `$${saved.toLocaleString()}`],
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
      <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] text-navy">Stats</h1>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, value]) => (
          <div key={label} className="card">
            <p className="data text-3xl font-semibold text-navy">{value}</p>
            <p className="mt-1 text-sm text-muted">{label}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted">
        Money saved = for each ride with n people, (n − 1) × the destination&apos;s max fare. Counts reflect current data;
        deleted trips and accounts aren&apos;t included. Visitor counts are in Vercel Analytics.
      </p>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-navy">Reports ({(reports ?? []).length})</h2>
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

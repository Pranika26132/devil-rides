import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { PUBLIC_COUNTER_MIN } from "@/lib/constants";
import { getDestination } from "@/lib/destinations";
import { createClient } from "@/lib/supabase/server";

async function userCount(): Promise<number | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("public_user_count");
    return error ? null : Number(data);
  } catch {
    return null;
  }
}

export default async function Home() {
  const count = await userCount();
  const rdu = getDestination("rdu")!;
  return (
    <div className="space-y-8 pt-2">
      <section>
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Split your ride to RDU</h1>
        <p className="mt-2 text-[17px] leading-relaxed text-muted">
          Find Duke students leaving when you are. Up to ~${rdu.fare.maxTotal} alone, about $
          {Math.round(rdu.fare.maxTotal / 4)} each with four.
        </p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <Link href="/trip/new?dir=to" className="btn-primary w-full">
          Leaving Duke
        </Link>
        <Link href="/trip/new?dir=from" className="btn-secondary w-full">
          Back to Duke
        </Link>
      </section>

      <section className="space-y-2 border-t border-line pt-6 text-[15px] leading-relaxed text-muted">
        <p>
          Enter your flight or train time, join a ride leaving around then (or post yours), then text your group and
          split the Uber or Lyft. Works for RDU, Durham Amtrak and the bus station.
        </p>
        <p>Duke email required to join. Anyone can browse.</p>
        {count !== null && count >= PUBLIC_COUNTER_MIN && (
          <p>
            {count.toLocaleString()} Duke students have used {APP_NAME}.
          </p>
        )}
      </section>
    </div>
  );
}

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
    <div className="space-y-8 pt-4">
      <section>
        <h1 className="text-4xl font-extrabold leading-tight tracking-tight text-duke-navy">Split your ride to RDU.</h1>
        <p className="mt-3 text-lg text-muted">
          Find Duke students leaving when you are. Up to ~${rdu.fare.maxTotal} alone, about $
          {Math.round(rdu.fare.maxTotal / 4)} each with four.
        </p>
      </section>

      <section className="space-y-3">
        <Link href="/trip/new?dir=to" className="btn-primary w-full py-5 text-lg">
          🎒 Leaving Duke
        </Link>
        <Link href="/trip/new?dir=from" className="btn-secondary w-full py-5 text-lg">
          🏠 Back to Duke
        </Link>
        {count !== null && count >= PUBLIC_COUNTER_MIN && (
          <p className="text-center text-sm text-muted">
            {count.toLocaleString()} Duke students have used {APP_NAME}
          </p>
        )}
      </section>

      <ol className="space-y-2 text-sm text-muted">
        <li>1. Enter your flight or train time.</li>
        <li>2. Join a ride leaving around then, or post yours.</li>
        <li>3. Text your group and split the Uber or Lyft.</li>
      </ol>
      <p className="text-xs text-muted">
        Works for RDU, Durham Amtrak and the bus station. Duke email required to join.
      </p>
    </div>
  );
}

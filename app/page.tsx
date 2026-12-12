import Link from "next/link";
import { APP_NAME } from "@/lib/config";
import { PUBLIC_COUNTER_MIN } from "@/lib/constants";
import { getSessionUser } from "@/lib/auth";
import { getDestination } from "@/lib/destinations";
import { createClient } from "@/lib/supabase/server";

async function userCount(): Promise<number | null> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("public_user_count");
    if (error) return null;
    return Number(data);
  } catch {
    return null;
  }
}

export default async function Home() {
  const count = await userCount();
  let signedIn = false;
  try {
    signedIn = !!(await getSessionUser()).user;
  } catch {
    // Supabase not configured yet
  }
  const rdu = getDestination("rdu")!;
  return (
    <div className="space-y-8">
      <section className="pt-4">
        <p className="text-sm font-semibold uppercase tracking-wider text-duke">For Duke students</p>
        <h1 className="mt-2 text-4xl font-extrabold leading-tight tracking-tight text-duke-navy">
          Heading home for break? Split the ride.
        </h1>
        <p className="mt-3 text-lg text-muted">
          {APP_NAME} finds other Duke students going to (or coming back from) RDU, Amtrak, or the bus station around the
          same time as you, so you can share an Uber or Lyft instead of paying for the whole car.
        </p>
        <div className="mt-6 flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <Link href="/trip/new" className="btn-primary">
              Leaving Duke
            </Link>
            <Link href="/trip/new?dir=from" className="btn-primary">
              Back to Duke
            </Link>
          </div>
          {signedIn ? (
            <Link href="/my" className="btn-secondary">
              My trips and rides
            </Link>
          ) : (
            <Link href="/login" className="btn-secondary">
              Sign in with your Duke email
            </Link>
          )}
        </div>
        {count !== null && count >= PUBLIC_COUNTER_MIN && (
          <p className="mt-4 text-center text-sm text-muted">
            <span className="font-bold text-duke-navy">{count.toLocaleString()}</span> Duke{" "}
            {count === 1 ? "student has" : "students have"} used {APP_NAME}
          </p>
        )}
      </section>

      <section className="card">
        <h2 className="text-lg font-bold text-duke-navy">How it works</h2>
        <ol className="mt-3 space-y-4">
          {[
            ["Add your trip", "Your flight or train time, and the earliest you'd leave campus."],
            ["See who's leaving when you are", "Rides are ranked by how well the timing fits you. Join one or post your own."],
            ["Split the fare", "Once you're in a ride, you can see each other's contact info. Book one car and split it."],
          ].map(([title, body], i) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-duke text-sm font-bold text-white">
                {i + 1}
              </span>
              <div>
                <p className="font-semibold">{title}</p>
                <p className="text-sm text-muted">{body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <p className="text-sm text-muted">
          Example: Duke → RDU is up to ~${rdu.fare.maxTotal} total with tip ({rdu.fare.note}). Split 4 ways, that&apos;s
          about ${Math.round(rdu.fare.maxTotal / 4)} each.
        </p>
        <p className="mt-3 text-sm text-muted">
          {APP_NAME} doesn&apos;t book rides or handle payments. It only helps you find each other. Your contact info is
          only shown to people in the same ride as you.
        </p>
      </section>
    </div>
  );
}

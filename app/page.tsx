import Link from "next/link";
import { ChevronRight, PlaneLanding, PlaneTakeoff } from "lucide-react";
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
    <div className="space-y-8">
      <section className="pt-2">
        <h1 className="text-[2.5rem] font-extrabold leading-[1.02] tracking-[-0.025em] text-navy [font-stretch:110%] text-balance">
          Split your ride to RDU.
        </h1>
        <p className="mt-3 max-w-[34ch] text-lg leading-snug text-muted">
          Find Duke students leaving when you are. Up to <span className="data text-ink">~${rdu.fare.maxTotal}</span>{" "}
          alone, about <span className="data text-ink">${Math.round(rdu.fare.maxTotal / 4)}</span> each with four.
        </p>
      </section>

      <section className="space-y-3" aria-label="Start">
        <StartLink href="/trip/new?dir=to" icon={<PlaneTakeoff className="size-6" strokeWidth={1.9} />} title="Leaving Duke" sub="To RDU, Amtrak or the bus station" primary />
        <StartLink href="/trip/new?dir=from" icon={<PlaneLanding className="size-6" strokeWidth={1.9} />} title="Back to Duke" sub="From RDU, Amtrak or the bus station" />
      </section>

      <section className="space-y-2 text-sm text-muted">
        <p>
          Enter your flight or train time, join a ride leaving around then (or post yours), then text your group and
          split the Uber or Lyft.
        </p>
        <p>Duke email required to join. Browsing is open to anyone.</p>
        {count !== null && count >= PUBLIC_COUNTER_MIN && (
          <p className="data text-xs text-ink">
            {count.toLocaleString()} Duke students have used {APP_NAME}
          </p>
        )}
      </section>
    </div>
  );
}

function StartLink({
  href,
  icon,
  title,
  sub,
  primary,
}: {
  href: string;
  icon: React.ReactNode;
  title: string;
  sub: string;
  primary?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`group flex items-center gap-4 rounded-[14px] p-4 transition-[background-color,border-color,transform] duration-150 active:scale-[0.99] ${
        primary ? "bg-amber text-navy hover:bg-amber-hover" : "border border-navy/20 text-navy hover:border-navy/40 hover:bg-navy/5"
      }`}
    >
      <span className={`grid size-11 shrink-0 place-items-center rounded-[10px] ${primary ? "bg-navy/10" : "bg-navy/5"}`} aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold leading-tight">{title}</span>
        <span className={`block text-sm ${primary ? "text-navy/75" : "text-muted"}`}>{sub}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </Link>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bus, ChevronLeft, ChevronRight, Plane, PlaneLanding, PlaneTakeoff, TrainFront, type LucideIcon } from "lucide-react";
import { DESTINATIONS, getDestination, type Destination, type Direction } from "@/lib/destinations";
import { defaultLatestWait, describeWindow, readyToLeave } from "@/lib/matching";
import { easternDateKey, easternTimeKey, easternToDate } from "@/lib/time";
import { bufferFromLatestLeave, defaultLeaveTime, parseTrip, tripToParams, type TripFields } from "@/lib/trip";

const ICON: Record<string, LucideIcon> = { airport: Plane, train: TrainFront, bus: Bus };

/** Coming back: default "latest I'd wait" (ready time + 1 hr). */
function defaultWait(dest: Destination, date: string, time: string): string {
  try {
    return easternTimeKey(defaultLatestWait(readyToLeave(easternToDate(date, time), dest.defaultReturnBufferMinutes)));
  } catch {
    return "";
  }
}

/**
 * Build trip fields from what's on screen.
 * Going out: earliest and latest "I'd leave campus" times (latest is stored as a buffer).
 * Coming back: latest "I'd wait" time.
 */
function buildFields(dest: Destination, direction: Direction, date: string, time: string, early: string, late: string): TripFields | null {
  if (direction === "from") {
    return {
      destination: dest.id,
      direction,
      date,
      departureTime: time,
      bufferMinutes: dest.defaultReturnBufferMinutes,
      earliestTime: "",
      latestTime: late,
    };
  }
  const buf = bufferFromLatestLeave(dest.id, date, time, late);
  return {
    destination: dest.id,
    direction,
    date,
    departureTime: time,
    bufferMinutes: buf ?? NaN,
    earliestTime: early,
  };
}

export default function TripForm({ initialDirection }: { initialDirection?: Direction }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [direction, setDirection] = useState<Direction | null>(initialDirection ?? null);
  const [destId, setDestId] = useState<string | null>(null);
  const [date, setDate] = useState(() => easternDateKey(new Date()));
  const [time, setTime] = useState("");
  // Typed times; until touched, each follows its default (shown in gray).
  const [early, setEarly] = useState("");
  const [late, setLate] = useState("");
  const [earlyTouched, setEarlyTouched] = useState(false);
  const [lateTouched, setLateTouched] = useState(false);

  const step = !direction ? 1 : !destId ? 2 : 3;
  const dest = destId ? getDestination(destId)! : null;
  const out = direction !== "from";
  const ready = !!(dest && direction && time);
  // Going out, both times default to e.g. 2 hours before the flight. Coming back, "latest I'd wait" defaults to ready + 1 hr.
  const leaveDefault = ready && out ? defaultLeaveTime(dest!.id, date, time) : "";
  const effEarly = earlyTouched ? early : leaveDefault;
  const effLate = lateTouched ? late : out ? leaveDefault : ready ? defaultWait(dest!, date, time) : "";
  const fields = ready ? buildFields(dest!, direction!, date, time, effEarly, effLate) : null;
  const preview = fields ? parseTrip(fields) : null;

  const back = () => {
    setEarlyTouched(false);
    setLateTouched(false);
    if (step === 3) setDestId(null);
    else setDirection(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3" aria-label={`Step ${step} of 3`}>
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {[1, 2, 3].map((n) => (
            <span key={n} className={`h-1 flex-1 rounded-full transition-colors duration-300 ${n <= step ? "bg-navy" : "bg-line"}`} />
          ))}
        </div>
        <span className="data text-xs font-semibold text-muted">{step}/3</span>
      </div>

      {step === 1 && (
        <div className="space-y-3">
          <h1 className={H1}>Where are you headed?</h1>
          <BigButton onClick={() => setDirection("to")} Icon={PlaneTakeoff} title="Leaving Duke" sub="To the airport or station" />
          <BigButton onClick={() => setDirection("from")} Icon={PlaneLanding} title="Back to Duke" sub="From the airport or station" />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <h1 className={H1}>{direction === "to" ? "Going to…" : "Coming from…"}</h1>
          {DESTINATIONS.map((d) => (
            <BigButton key={d.id} onClick={() => setDestId(d.id)} Icon={ICON[d.kind]} title={d.name} code={d.code} />
          ))}
        </div>
      )}

      {step === 3 && dest && (
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (fields && preview?.ok) startTransition(() => router.push(`/rides?${tripToParams(fields)}`));
          }}
        >
          <h1 className={H1}>
            {direction === "to"
              ? `When's your ${dest.departureNoun}?`
              : dest.kind === "airport"
                ? "When do you land?"
                : `When does your ${dest.departureNoun} get in?`}
          </h1>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="date" className="label">
                Date
              </label>
              <input
                id="date"
                type="date"
                required
                value={date}
                min={easternDateKey(new Date())}
                onChange={(e) => setDate(e.target.value)}
                className="field"
              />
            </div>
            <div>
              <label htmlFor="time" className="label">
                Time
              </label>
              <input id="time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} className="field" autoFocus />
            </div>
          </div>

          {time && out && (
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-3">
                <TimeField id="early" label="Earliest I'd leave campus" value={effEarly} touched={earlyTouched} onChange={(v) => { setEarlyTouched(true); setEarly(v); }} />
                <TimeField id="late" label="Latest I'd leave campus" value={effLate} touched={lateTouched} onChange={(v) => { setLateTouched(true); setLate(v); }} />
              </div>
              {!(earlyTouched && lateTouched) && (
                <p className="text-xs text-muted">
                  Filled in {dest.defaultLeaveBeforeMinutes >= 60 ? `${dest.defaultLeaveBeforeMinutes / 60} hours` : `${dest.defaultLeaveBeforeMinutes} min`} before your {dest.departureNoun}. Change either one if you&apos;re flexible.
                </p>
              )}
            </div>
          )}

          {time && !out && (
            <div className="space-y-1.5">
              <TimeField id="late" label={`Latest I'd wait at ${dest.placePhrase}`} value={effLate} touched={lateTouched} onChange={(v) => { setLateTouched(true); setLate(v); }} />
              {!lateTouched && <p className="text-xs text-muted">Filled in 1 hour after you&apos;d be ready. Pick any time you like.</p>}
            </div>
          )}

          {preview && (
            <div aria-live="polite">
              {preview.ok ? (
                <p className="board px-4 py-3 text-[0.95rem] font-semibold leading-snug">
                  <span className="data mb-1 block text-[0.7rem] tracking-[0.12em] text-amber">YOUR WINDOW</span>
                  {describeWindow(preview.window, direction!, dest.placePhrase)}
                </p>
              ) : (
                <p className="error">{preview.error}</p>
              )}
            </div>
          )}

          <button className="btn-primary w-full text-lg" disabled={pending || !preview?.ok}>
            {pending ? "Finding rides…" : "Find rides"}
          </button>
        </form>
      )}

      {step > 1 && (
        <button type="button" onClick={back} className="btn-ghost w-full">
          <ChevronLeft className="size-5" aria-hidden />
          Back
        </button>
      )}
    </div>
  );
}

/** Time input; an untouched default shows in gray. */
function TimeField({
  id,
  label,
  value,
  touched,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  touched: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input
        id={id}
        type="time"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`field data ${touched ? "text-ink" : "text-muted"}`}
      />
    </div>
  );
}

const H1 = "text-[1.9rem] font-extrabold leading-tight tracking-[-0.02em] text-navy text-balance";

function BigButton({
  onClick,
  Icon,
  title,
  sub,
  code,
}: {
  onClick: () => void;
  Icon: LucideIcon;
  title: string;
  sub?: string;
  code?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-4 rounded-[14px] border border-line bg-sheet p-4 text-left transition-[border-color,background-color,transform] duration-150 hover:border-navy/40 hover:bg-white active:scale-[0.99]"
    >
      <span className="grid size-11 shrink-0 place-items-center rounded-[10px] bg-navy text-board" aria-hidden>
        <Icon className="size-5" strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-bold leading-tight text-navy">{title}</span>
        {sub && <span className="block text-sm text-muted">{sub}</span>}
      </span>
      {code && <span className="data text-sm font-semibold tracking-[0.06em] text-muted">{code}</span>}
      <ChevronRight className="size-5 shrink-0 text-navy/60 transition-transform group-hover:translate-x-0.5" aria-hidden />
    </button>
  );
}

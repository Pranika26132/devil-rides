"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronRight } from "lucide-react";
import { DESTINATIONS, getDestination, type Destination, type Direction } from "@/lib/destinations";
import { defaultLatestWait, describeWindow, readyToLeave } from "@/lib/matching";
import { easternDateKey, easternTimeKey, easternToDate } from "@/lib/time";
import { bufferFromLatestLeave, defaultLeaveTime, parseTrip, tripToParams, type TripFields } from "@/lib/trip";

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

export default function TripForm({
  initialDirection,
  initialDest,
  initialDate,
}: {
  initialDirection?: Direction;
  initialDest?: string;
  initialDate?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [direction, setDirection] = useState<Direction | null>(initialDirection ?? null);
  const [destId, setDestId] = useState<string | null>(initialDest ?? null);
  const [date, setDate] = useState(() => initialDate ?? easternDateKey(new Date()));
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
      <p className="text-sm text-muted">Step {step} of 3</p>

      {step === 1 && (
        <div className="space-y-4">
          <h1 className={H1}>Where are you headed?</h1>
          <OptionList>
            <Option onClick={() => setDirection("to")} title="Leaving Duke" sub="To the airport or station" />
            <Option onClick={() => setDirection("from")} title="Back to Duke" sub="From the airport or station" />
          </OptionList>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4">
          <h1 className={H1}>{direction === "to" ? "Going to…" : "Coming from…"}</h1>
          <OptionList>
            {DESTINATIONS.map((d) => (
              <Option key={d.id} onClick={() => setDestId(d.id)} title={d.name} />
            ))}
          </OptionList>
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
                <p className="notice text-[15px]">{describeWindow(preview.window, direction!, dest.placePhrase)}</p>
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
        className={`field ${touched ? "text-ink" : "text-muted"}`}
      />
    </div>
  );
}

const H1 = "title";

function OptionList({ children }: { children: React.ReactNode }) {
  return <div className="divide-y divide-line overflow-hidden rounded-md border border-line">{children}</div>;
}

function Option({ onClick, title, sub }: { onClick: () => void; title: string; sub?: string }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-soft">
      <span className="min-w-0 flex-1">
        <span className="block text-base">{title}</span>
        {sub && <span className="block text-sm text-muted">{sub}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden />
    </button>
  );
}

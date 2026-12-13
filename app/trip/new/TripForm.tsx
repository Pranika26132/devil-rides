"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DESTINATIONS, getDestination, type Destination, type Direction } from "@/lib/destinations";
import { defaultEarliestLeave, defaultLatestWait, describeWindow, latestLeave, readyToLeave } from "@/lib/matching";
import { easternDateKey, easternTimeKey, easternToDate } from "@/lib/time";
import { parseTrip, tripToParams, type TripFields } from "@/lib/trip";

const ICON: Record<string, string> = { airport: "✈️", train: "🚆", bus: "🚌" };

/** Default flexible time: earliest leave (going out) or latest wait (coming back). */
function defaultFlex(dest: Destination, direction: Direction, date: string, time: string): string {
  try {
    const t = easternToDate(date, time);
    return direction === "from"
      ? easternTimeKey(defaultLatestWait(readyToLeave(t, dest.defaultReturnBufferMinutes)))
      : easternTimeKey(defaultEarliestLeave(latestLeave(t, dest.defaultBufferMinutes, dest.driveMinutes)));
  } catch {
    return "";
  }
}

/** Build trip fields; `flex` is the user's chosen time (or the default). */
function buildFields(dest: Destination, direction: Direction, date: string, time: string, flex: string): TripFields | null {
  try {
    const t = easternToDate(date, time);
    if (direction === "from") {
      const buf = dest.defaultReturnBufferMinutes;
      return {
        destination: dest.id,
        direction,
        date,
        departureTime: time,
        bufferMinutes: buf,
        earliestTime: "",
        latestTime: flex || easternTimeKey(defaultLatestWait(readyToLeave(t, buf))),
      };
    }
    const buf = dest.defaultBufferMinutes;
    return {
      destination: dest.id,
      direction,
      date,
      departureTime: time,
      bufferMinutes: buf,
      earliestTime: flex || easternTimeKey(defaultEarliestLeave(latestLeave(t, buf, dest.driveMinutes))),
    };
  } catch {
    return null;
  }
}

export default function TripForm({ initialDirection }: { initialDirection?: Direction }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [direction, setDirection] = useState<Direction | null>(initialDirection ?? null);
  const [destId, setDestId] = useState<string | null>(null);
  const [date, setDate] = useState(() => easternDateKey(new Date()));
  const [time, setTime] = useState("");
  const [flex, setFlex] = useState("");
  const [flexTouched, setFlexTouched] = useState(false);

  const step = !direction ? 1 : !destId ? 2 : 3;
  const dest = destId ? getDestination(destId)! : null;
  // Until the user picks their own time, follow the default for the flight time entered.
  const effectiveFlex = dest && direction && time ? (flexTouched ? flex : defaultFlex(dest, direction, date, time)) : "";
  const fields = dest && direction && time ? buildFields(dest, direction, date, time, effectiveFlex) : null;
  const preview = fields ? parseTrip(fields) : null;

  const back = () => {
    setFlexTouched(false);
    if (step === 3) setDestId(null);
    else setDirection(null);
  };

  return (
    <div className="space-y-6">
      <p className="text-sm font-semibold text-muted">Step {step} of 3</p>

      {step === 1 && (
        <div className="space-y-3">
          <h1 className="text-3xl font-extrabold text-duke-navy">Where are you headed?</h1>
          <BigButton onClick={() => setDirection("to")} icon="🎒" title="Leaving Duke" sub="To the airport or station" />
          <BigButton onClick={() => setDirection("from")} icon="🏠" title="Back to Duke" sub="From the airport or station" />
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <h1 className="text-3xl font-extrabold text-duke-navy">{direction === "to" ? "Going to…" : "Coming from…"}</h1>
          {DESTINATIONS.map((d) => (
            <BigButton key={d.id} onClick={() => setDestId(d.id)} icon={ICON[d.kind]} title={d.name} />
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
          <h1 className="text-3xl font-extrabold text-duke-navy">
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

          {time && (
            <div>
              <label htmlFor="flex" className="label">
                {direction === "to" ? "Earliest I'd leave campus" : `Latest I'd wait at ${dest.placePhrase}`}
              </label>
              <input
                id="flex"
                type="time"
                required
                value={effectiveFlex}
                onChange={(e) => {
                  setFlexTouched(true);
                  setFlex(e.target.value);
                }}
                className="field"
              />
              {!flexTouched && (
                <p className="mt-1.5 text-xs text-muted">
                  {direction === "to"
                    ? "Filled in 2 hours before the latest you can leave. Pick any time you like."
                    : "Filled in 1 hour after you'd be ready. Pick any time you like."}
                </p>
              )}
            </div>
          )}

          {preview && (
            <p className={preview.ok ? "notice text-base font-semibold" : "error"} aria-live="polite">
              {preview.ok ? describeWindow(preview.window, direction!, dest.placePhrase) : preview.error}
            </p>
          )}

          <button className="btn-primary w-full text-lg" disabled={pending || !preview?.ok}>
            {pending ? "Finding rides…" : "Find rides"}
          </button>
        </form>
      )}

      {step > 1 && (
        <button type="button" onClick={back} className="btn-ghost w-full">
          ← Back
        </button>
      )}
    </div>
  );
}

function BigButton({ onClick, icon, title, sub }: { onClick: () => void; icon: string; title: string; sub?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-4 rounded-2xl border border-line bg-white p-5 text-left shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition hover:border-duke active:scale-[0.99]"
    >
      <span className="text-3xl" aria-hidden>
        {icon}
      </span>
      <span>
        <span className="block text-lg font-bold text-duke-navy">{title}</span>
        {sub && <span className="block text-sm text-muted">{sub}</span>}
      </span>
    </button>
  );
}

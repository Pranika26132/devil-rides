"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { DESTINATIONS, getDestination, type Destination, type Direction } from "@/lib/destinations";
import { defaultEarliestLeave, defaultLatestWait, describeWindow, latestLeave, readyToLeave } from "@/lib/matching";
import { easternDateKey, easternTimeKey, easternToDate, formatDate, formatTime } from "@/lib/time";
import { parseTrip, tripToParams, type TripFields } from "@/lib/trip";

function defaultBuffer(d: Destination, dir: Direction) {
  return dir === "from" ? d.defaultReturnBufferMinutes : d.defaultBufferMinutes;
}

export default function TripForm({ initialDirection = "to" }: { initialDirection?: Direction }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [direction, setDirection] = useState<Direction>(initialDirection);
  const [destination, setDestination] = useState("rdu");
  const [date, setDate] = useState(() => easternDateKey(new Date()));
  const [departureTime, setDepartureTime] = useState("");
  const [bufferMin, setBufferMin] = useState(defaultBuffer(getDestination("rdu")!, initialDirection));
  const [flexTime, setFlexTime] = useState("");
  const [flexTouched, setFlexTouched] = useState(false);
  const [showBuffer, setShowBuffer] = useState(false);

  const dest = getDestination(destination)!;
  const goingOut = direction === "to";
  const place = dest.kind === "airport" ? "airport" : "station";

  // The anchor for the default flexible time: latest leave (out) or ready time (back).
  const anchor = useMemo(() => {
    if (!date || !departureTime) return null;
    try {
      const t = easternToDate(date, departureTime);
      return goingOut ? latestLeave(t, bufferMin, dest.driveMinutes) : readyToLeave(t, bufferMin);
    } catch {
      return null;
    }
  }, [date, departureTime, bufferMin, dest.driveMinutes, goingOut]);

  // Prefill: earliest = latest − 2 hrs (out), or latest wait = ready + 1 hr (back).
  const effectiveFlex =
    flexTouched || !anchor
      ? flexTime
      : easternTimeKey(goingOut ? defaultEarliestLeave(anchor) : defaultLatestWait(anchor));

  const fields: TripFields = {
    destination,
    direction,
    date,
    departureTime,
    bufferMinutes: bufferMin,
    earliestTime: goingOut ? effectiveFlex : "",
    ...(goingOut ? {} : { latestTime: effectiveFlex }),
  };
  const preview = anchor ? parseTrip(fields) : null;

  function chooseDestination(id: string) {
    setDestination(id);
    setBufferMin(defaultBuffer(getDestination(id)!, direction));
  }

  function chooseDirection(d: Direction) {
    setDirection(d);
    setBufferMin(defaultBuffer(dest, d));
    setFlexTouched(false);
    setFlexTime("");
    setShowBuffer(false);
  }

  const bufferOptions = goingOut ? dest.bufferOptions : dest.returnBufferOptions;

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!preview?.ok) return;
        setError(null);
        startTransition(() => router.push(`/rides?${tripToParams(fields)}`));
      }}
    >
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Direction</legend>
        <label className="chip text-base">
          <input type="radio" name="direction" checked={goingOut} onChange={() => chooseDirection("to")} className="sr-only" />
          Leaving Duke
        </label>
        <label className="chip text-base">
          <input type="radio" name="direction" checked={!goingOut} onChange={() => chooseDirection("from")} className="sr-only" />
          Back to Duke
        </label>
      </fieldset>

      <fieldset className="card space-y-3">
        <legend className="sr-only">{goingOut ? "Destination" : "Coming from"}</legend>
        <p className="label">{goingOut ? "Where are you going?" : "Where are you coming back from?"}</p>
        <div className="grid grid-cols-1 gap-2">
          {DESTINATIONS.map((d) => (
            <label key={d.id} className="chip justify-start px-4 text-base">
              <input
                type="radio"
                name="destination"
                value={d.id}
                checked={destination === d.id}
                onChange={() => chooseDestination(d.id)}
                className="sr-only"
              />
              {d.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="card space-y-4">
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
            <label htmlFor="departure_time" className="label">
              {goingOut
                ? `${dest.departureNoun[0].toUpperCase()}${dest.departureNoun.slice(1)} time`
                : dest.kind === "airport"
                  ? "Flight lands"
                  : `${dest.departureNoun[0].toUpperCase()}${dest.departureNoun.slice(1)} arrives`}
            </label>
            <input
              id="departure_time"
              type="time"
              required
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              className="field"
            />
          </div>
        </div>

        <div>
          <label htmlFor="flex_time" className="label">
            {goingOut ? "Earliest I'd leave campus" : `Latest I'd wait at the ${place}`}
          </label>
          <input
            id="flex_time"
            type="time"
            required
            value={effectiveFlex}
            onChange={(e) => {
              setFlexTouched(true);
              setFlexTime(e.target.value);
            }}
            className="field"
            disabled={!anchor}
          />
          {!anchor && (
            <p className="mt-1.5 text-xs text-muted">
              Enter your {dest.departureNoun} {goingOut ? "time" : "arrival time"} first.
            </p>
          )}
          {anchor && !flexTouched && (
            <p className="mt-1.5 text-xs text-muted">
              {goingOut
                ? "We filled in 2 hours before your latest time. Change it if you like."
                : "We filled in 1 hour after you'd be ready. Change it if you like."}
            </p>
          )}
        </div>

        {showBuffer ? (
          <div>
            <label htmlFor="buffer" className="label">
              {goingOut
                ? `Time I want at the ${place} before my ${dest.departureNoun}`
                : `Time to get off${dest.kind === "airport" ? " and get bags" : ""}`}
            </label>
            <select id="buffer" value={bufferMin} onChange={(e) => setBufferMin(Number(e.target.value))} className="field">
              {bufferOptions.map((o) => (
                <option key={o.minutes} value={o.minutes}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button
            type="button"
            className="text-sm font-semibold text-duke underline-offset-2 hover:underline"
            onClick={() => setShowBuffer(true)}
          >
            {goingOut
              ? `Arrive ${bufferMin} min before your ${dest.departureNoun}`
              : `${bufferMin} min to get off${dest.kind === "airport" ? " and get bags" : ""}`}{" "}
            · change
          </button>
        )}
      </div>

      {preview && (
        <div className={preview.ok ? "notice text-base" : "error"} aria-live="polite">
          {preview.ok ? (
            <>
              <p className="font-bold">{describeWindow(preview.window, direction, dest.placePhrase)}</p>
              {easternDateKey(goingOut ? preview.window.latest : preview.window.earliest) !== date && (
                <p className="mt-1 font-semibold">
                  That&apos;s on {formatDate(goingOut ? preview.window.latest : preview.window.earliest)}.
                </p>
              )}
              {easternDateKey(preview.window.earliest) !== easternDateKey(preview.window.latest) && (
                <p className="mt-1">
                  {goingOut
                    ? `Your earliest time is the night before (${formatDate(preview.window.earliest)}).`
                    : `Your latest time is after midnight (${formatDate(preview.window.latest)}).`}
                </p>
              )}
              <p className="mt-1 text-sm">
                {goingOut ? (
                  <>
                    {formatTime(preview.departure)} {dest.departureNoun} − {bufferMin} min at the {place} − ~
                    {dest.driveMinutes} min drive = leave by {formatTime(preview.window.latest)}.
                  </>
                ) : (
                  <>
                    {dest.kind === "airport" ? "Lands" : "Arrives"} {formatTime(preview.departure)} + {bufferMin} min to get out = ready at{" "}
                    {formatTime(preview.window.earliest)}. About {dest.driveMinutes} min back to campus.
                  </>
                )}
              </p>
            </>
          ) : (
            preview.error
          )}
        </div>
      )}

      {error && <p className="error">{error}</p>}
      <button className="btn-primary w-full text-lg" disabled={pending || !preview?.ok}>
        {pending ? "Finding rides…" : "Find rides"}
      </button>
    </form>
  );
}

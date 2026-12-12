"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { DESTINATIONS, PICKUP_SPOTS, getDestination } from "@/lib/destinations";
import { defaultEarliestLeave, describeWindow, latestLeave } from "@/lib/matching";
import { easternDateKey, easternTimeKey, easternToDate, formatDate, formatTime } from "@/lib/time";
import { parseTrip, tripToParams } from "@/lib/trip";

export default function TripForm({ defaultPickup }: { defaultPickup?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [destination, setDestination] = useState("rdu");
  const [pickupSpot, setPickupSpot] = useState(defaultPickup ?? "west");
  const [pickupNote, setPickupNote] = useState("");
  const [date, setDate] = useState(() => easternDateKey(new Date()));
  const [departureTime, setDepartureTime] = useState("");
  const [bufferMin, setBufferMin] = useState(getDestination("rdu")!.defaultBufferMinutes);
  const [earliestTime, setEarliestTime] = useState("");
  const [earliestTouched, setEarliestTouched] = useState(false);
  const [showBuffer, setShowBuffer] = useState(false);

  const dest = getDestination(destination)!;

  // Latest leave time from the current inputs (null until a time is entered).
  const latest = useMemo(() => {
    if (!date || !departureTime) return null;
    try {
      return latestLeave(easternToDate(date, departureTime), bufferMin, dest.driveMinutes);
    } catch {
      return null;
    }
  }, [date, departureTime, bufferMin, dest.driveMinutes]);

  // Prefill "earliest" with latest − 2 hrs until the user changes it.
  const effectiveEarliest = earliestTouched || !latest ? earliestTime : easternTimeKey(defaultEarliestLeave(latest));

  const preview = useMemo(() => {
    if (!latest) return null;
    return parseTrip({
      destination,
      pickupSpot,
      date,
      departureTime,
      bufferMinutes: bufferMin,
      earliestTime: effectiveEarliest,
    });
  }, [latest, destination, pickupSpot, date, departureTime, bufferMin, effectiveEarliest]);

  function chooseDestination(id: string) {
    setDestination(id);
    setBufferMin(getDestination(id)!.defaultBufferMinutes);
  }

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!preview?.ok) return;
        if (pickupSpot === "other" && !pickupNote.trim()) {
          setError("Tell people where to meet you.");
          return;
        }
        setError(null);
        const qs = tripToParams({
          destination,
          pickupSpot,
          pickupNote: pickupNote.trim(),
          date,
          departureTime,
          bufferMinutes: bufferMin,
          earliestTime: effectiveEarliest,
        });
        startTransition(() => router.push(`/rides?${qs}`));
      }}
    >
      <fieldset className="card space-y-3">
        <legend className="sr-only">Destination</legend>
        <p className="label">Where are you going?</p>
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

      <fieldset className="card space-y-3">
        <legend className="sr-only">Pickup spot</legend>
        <p className="label">Where should the car pick you up?</p>
        <div className="grid grid-cols-2 gap-2">
          {PICKUP_SPOTS.map((p) => (
            <label key={p.id} className="chip">
              <input
                type="radio"
                name="pickup_spot"
                value={p.id}
                checked={pickupSpot === p.id}
                onChange={() => setPickupSpot(p.id)}
                className="sr-only"
              />
              {p.name}
            </label>
          ))}
        </div>
        {pickupSpot === "other" && (
          <input
            name="pickup_note"
            value={pickupNote}
            onChange={(e) => setPickupNote(e.target.value)}
            maxLength={80}
            placeholder="e.g. Swift Ave apartments"
            className="field"
            required
          />
        )}
      </fieldset>

      <div className="card space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="date" className="label">
              Date
            </label>
            <input
              id="date"
              name="date"
              type="date"
              required
              value={date}
              min={easternDateKey(new Date())}
              onChange={(e) => setDate(e.target.value)}
              className="field"
            />
          </div>
          <div>
            <label htmlFor="departure_time" className="label capitalize">
              {dest.departureNoun} time
            </label>
            <input
              id="departure_time"
              name="departure_time"
              type="time"
              required
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              className="field"
            />
          </div>
        </div>

        <div>
          <label htmlFor="earliest_time" className="label">
            Earliest I&apos;d leave campus
          </label>
          <input
            id="earliest_time"
            name="earliest_time"
            type="time"
            required
            value={effectiveEarliest}
            onChange={(e) => {
              setEarliestTouched(true);
              setEarliestTime(e.target.value);
            }}
            className="field"
            disabled={!latest}
          />
          {!latest && <p className="mt-1.5 text-xs text-muted">Enter your {dest.departureNoun} time first.</p>}
          {latest && !earliestTouched && (
            <p className="mt-1.5 text-xs text-muted">We filled in 2 hours before your latest time. Change it if you like.</p>
          )}
        </div>

        <input type="hidden" name="buffer_min" value={bufferMin} />
        {showBuffer ? (
          <div>
            <label htmlFor="buffer" className="label">
              Time I want at the {dest.kind === "airport" ? "airport" : "station"} before my {dest.departureNoun}
            </label>
            <select id="buffer" value={bufferMin} onChange={(e) => setBufferMin(Number(e.target.value))} className="field">
              {dest.bufferOptions.map((o) => (
                <option key={o.minutes} value={o.minutes}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <button type="button" className="text-sm font-semibold text-duke underline-offset-2 hover:underline" onClick={() => setShowBuffer(true)}>
            Arrive {bufferMin} min before your {dest.departureNoun} · change
          </button>
        )}
      </div>

      {preview && (
        <div className={preview.ok ? "notice text-base" : "error"} aria-live="polite">
          {preview.ok ? (
            <>
              <p className="font-bold">{describeWindow(preview.window)}</p>
              {easternDateKey(preview.window.latest) !== date && (
                <p className="mt-1 font-semibold">That&apos;s on {formatDate(preview.window.latest)}.</p>
              )}
              {easternDateKey(preview.window.earliest) !== easternDateKey(preview.window.latest) && (
                <p className="mt-1">Your earliest time is the night before ({formatDate(preview.window.earliest)}).</p>
              )}
              <p className="mt-1 text-sm">
                {formatTime(preview.departure)} {dest.departureNoun} − {bufferMin} min at the{" "}
                {dest.kind === "airport" ? "airport" : "station"} − ~{dest.driveMinutes} min drive = leave by{" "}
                {formatTime(preview.window.latest)}.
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

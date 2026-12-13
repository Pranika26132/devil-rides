"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DESTINATIONS } from "@/lib/destinations";
import { easternDateKey } from "@/lib/time";

const DUKE = "duke";
const LABEL: Record<string, string> = {
  [DUKE]: "Duke University",
  rdu: "RDU (Raleigh–Durham Intl.)",
  amtrak: "Durham Amtrak Station",
  greyhound: "Durham Station (bus)",
};
const label = (id: string) => LABEL[id] ?? DESTINATIONS.find((d) => d.id === id)?.name ?? id;

/**
 * Flight-search style From / To / Date. One end is always Duke: picking a
 * station as "From" makes "To" Duke, and picking Duke makes "To" a station.
 * Sends you to the trip form with those filled in, to add your flight time.
 */
export default function SearchCard() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const today = easternDateKey(new Date());
  const [from, setFrom] = useState(DUKE);
  const [to, setTo] = useState("rdu");
  const [date, setDate] = useState(today);

  const toOptions = from === DUKE ? DESTINATIONS.map((d) => d.id) : [DUKE];

  return (
    <form
      className="grid gap-3 rounded-md bg-white p-4 text-ink shadow-[0_8px_24px_rgba(1,33,105,0.18)] md:grid-cols-[1.2fr_1.2fr_0.9fr_auto] md:items-end md:p-5"
      onSubmit={(e) => {
        e.preventDefault();
        const dir = from === DUKE ? "to" : "from";
        const dest = from === DUKE ? to : from;
        startTransition(() => router.push(`/trip/new?dir=${dir}&dest=${dest}&date=${date}`));
      }}
    >
      <div>
        <label htmlFor="from" className="label">
          From
        </label>
        <select
          id="from"
          className="field"
          value={from}
          onChange={(e) => {
            const v = e.target.value;
            setFrom(v);
            setTo(v === DUKE ? "rdu" : DUKE);
          }}
        >
          {[DUKE, ...DESTINATIONS.map((d) => d.id)].map((id) => (
            <option key={id} value={id}>
              {label(id)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="to" className="label">
          To
        </label>
        <select id="to" className="field" value={to} onChange={(e) => setTo(e.target.value)}>
          {toOptions.map((id) => (
            <option key={id} value={id}>
              {label(id)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="date" className="label">
          Date
        </label>
        <input id="date" type="date" required className="field" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
      </div>
      <button className="btn-primary w-full md:w-auto md:px-6" disabled={pending}>
        {pending ? "Finding…" : "Find a ride"}
      </button>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { CONTACT_FIELDS, type ContactKind } from "@/lib/types";
import { saveProfile, type ProfileState } from "./actions";

interface Props {
  setup: boolean;
  next: string;
  firstName: string;
  classYear: number | null;
  contacts: Partial<Record<ContactKind, { value: string; shared: boolean }>>;
}

export default function ProfileForm({ setup, next, firstName, classYear, contacts }: Props) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 6 }, (_, i) => thisYear + i);
  if (classYear && !years.includes(classYear)) years.unshift(classYear);

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="setup" value={setup ? "1" : "0"} />
      <input type="hidden" name="next" value={next} />

      <div className="card space-y-4">
        <div>
          <label htmlFor="first_name" className="label">
            First name
          </label>
          <input id="first_name" name="first_name" required maxLength={40} defaultValue={firstName} className="field" autoComplete="given-name" />
        </div>
        <div>
          <label htmlFor="class_year" className="label">
            Class year <span className="font-normal text-muted">(optional)</span>
          </label>
          <select id="class_year" name="class_year" defaultValue={classYear ?? ""} className="field">
            <option value="">Prefer not to say</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-muted">Everyone signed in can see your first name and class year on ride listings.</p>
      </div>

      <div className="card space-y-4">
        <div>
          <h2 className="font-bold text-duke-navy">How should your ride group reach you?</h2>
          <p className="mt-1 text-sm text-muted">
            Only people in the same ride as you can see what you share. Fill in as many as you like.
          </p>
        </div>
        {CONTACT_FIELDS.map((f) => {
          const c = contacts[f.kind];
          return (
            <div key={f.kind}>
              <div className="mb-1.5 flex items-center justify-between gap-3">
                <label htmlFor={`contact_${f.kind}`} className="text-sm font-semibold text-duke-navy">
                  {f.label}
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted">
                  Share with my ride
                  <input
                    type="checkbox"
                    name={`share_${f.kind}`}
                    defaultChecked={c ? c.shared : true}
                    className="peer sr-only"
                  />
                  <span className="relative h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-duke peer-focus-visible:ring-2 peer-focus-visible:ring-duke/30 after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5" />
                </label>
              </div>
              <input
                id={`contact_${f.kind}`}
                name={`contact_${f.kind}`}
                defaultValue={c?.value ?? ""}
                placeholder={f.placeholder}
                inputMode={f.inputMode}
                autoCapitalize="none"
                maxLength={100}
                className="field"
              />
            </div>
          );
        })}
      </div>

      {state.error && <p className="error">{state.error}</p>}
      {state.saved && <p className="notice">Saved.</p>}
      <button className="btn-primary w-full" disabled={pending}>
        {pending ? "Saving…" : setup ? "Continue" : "Save profile"}
      </button>
    </form>
  );
}

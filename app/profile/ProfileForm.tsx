"use client";

import { useActionState } from "react";
import { saveProfile, type ProfileState } from "./actions";

interface Props {
  setup: boolean;
  next: string;
  email: string;
  firstName: string;
  phone: string;
}

export default function ProfileForm({ setup, next, email, firstName, phone }: Props) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="setup" value={setup ? "1" : "0"} />
      <input type="hidden" name="next" value={next} />

      <div className="card space-y-4">
        <div>
          <label htmlFor="first_name" className="label">
            First name
          </label>
          <input
            id="first_name"
            name="first_name"
            required
            maxLength={40}
            defaultValue={firstName}
            className="field"
            autoComplete="given-name"
            autoFocus={setup}
          />
        </div>
        <div>
          <label htmlFor="phone" className="label">
            Phone <span className="font-normal text-muted">(so your ride group can text you)</span>
          </label>
          <input
            id="phone"
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={30}
            defaultValue={phone}
            placeholder="(919) 555-0123"
            className="field"
          />
        </div>
        <p className="text-xs text-muted">
          Only people in the same ride as you see your phone and Duke email ({email}). Everyone else just sees your
          first name.
        </p>
      </div>

      {state.error && <p className="error">{state.error}</p>}
      {state.saved && <p className="notice">Saved.</p>}
      <button className="btn-primary w-full" disabled={pending}>
        {pending ? "Saving…" : setup ? "Continue" : "Save"}
      </button>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { saveProfile, type ProfileState } from "./actions";

interface Props {
  setup: boolean;
  next: string;
  /** Verified Duke email, or "" for a guest. */
  email: string;
  verified: boolean;
  firstName: string;
  phone: string;
  instagram: string;
  contactsVerifiedOnly: boolean;
}

export default function ProfileForm({ setup, next, email, verified, firstName, phone, instagram, contactsVerifiedOnly }: Props) {
  const [state, action, pending] = useActionState<ProfileState, FormData>(saveProfile, {});

  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="setup" value={setup ? "1" : "0"} />
      <input type="hidden" name="next" value={next} />

      <div className="space-y-4">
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
        <fieldset className="space-y-3">
          <legend className="label">
            How your ride group can reach you{" "}
            <span className="font-normal text-muted">{verified ? "(optional)" : "(at least one)"}</span>
          </legend>
          <div>
            <label htmlFor="phone" className="sr-only">
              Phone
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={30}
              defaultValue={phone}
              placeholder="Phone, e.g. (919) 555-0123"
              className="field"
            />
          </div>
          <div>
            <label htmlFor="instagram" className="sr-only">
              Instagram
            </label>
            <input
              id="instagram"
              name="instagram"
              autoCapitalize="none"
              autoCorrect="off"
              maxLength={60}
              defaultValue={instagram}
              placeholder="Instagram, e.g. @bluedevil"
              className="field"
            />
          </div>
        </fieldset>
        <p className="text-xs text-muted">
          Only people in the same ride as you see your contact info{verified ? ` and Duke email (${email})` : ""}. Everyone
          else just sees your first name.
        </p>
        {verified && (
          <label className="flex items-start gap-3 text-[15px]">
            <input
              type="checkbox"
              name="contacts_verified_only"
              defaultChecked={contactsVerifiedOnly}
              className="mt-1 size-4 shrink-0 accent-navy"
            />
            <span>
              Only share my contact info with verified Duke students
              <span className="block text-xs text-muted">Guests in your ride will see your first name, but not how to reach you.</span>
            </span>
          </label>
        )}
      </div>

      {state.error && <p className="error">{state.error}</p>}
      {state.saved && <p className="notice">Saved.</p>}
      <button className="btn-primary w-full" disabled={pending}>
        {pending ? "Saving…" : setup ? "Continue" : "Save"}
      </button>
    </form>
  );
}

import type { Metadata } from "next";
import { requireUser, safeNext } from "@/lib/auth";
import ConfirmButton from "@/components/ConfirmButton";
import { signOut } from "../login/actions";
import { deleteAccount } from "./actions";
import ProfileForm from "./ProfileForm";
import type { ContactKind, ContactMethod, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const sp = await searchParams;
  const { supabase, user } = await requireUser("/profile");
  const [{ data: profile }, { data: contactRows }] = await Promise.all([
    supabase.from("profiles").select("id, first_name, class_year").eq("id", user.id).maybeSingle<Profile>(),
    supabase.from("contact_methods").select("user_id, kind, value, shared").eq("user_id", user.id).returns<ContactMethod[]>(),
  ]);

  const setup = !profile;
  const contacts: Partial<Record<ContactKind, { value: string; shared: boolean }>> = {};
  for (const c of contactRows ?? []) contacts[c.kind] = { value: c.value, shared: c.shared };
  // Duke email is prefilled and shared by default.
  if (setup && !contacts.duke_email) contacts.duke_email = { value: user.email, shared: true };

  const errors: Record<string, string> = {
    delete: "We couldn't delete your account. Please try again.",
    "delete-config": "Account deletion isn't set up yet (missing SUPABASE_SECRET_KEY on the server).",
  };
  const error = typeof sp.error === "string" ? errors[sp.error] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-duke-navy">{setup ? "Set up your profile" : "Your profile"}</h1>
        <p className="mt-1 text-muted">{setup ? "Takes 30 seconds." : user.email}</p>
      </div>
      {error && <p className="error">{error}</p>}
      <ProfileForm
        setup={setup}
        next={safeNext(typeof sp.next === "string" ? sp.next : undefined, "/trip/new")}
        firstName={profile?.first_name ?? ""}
        classYear={profile?.class_year ?? null}
        contacts={contacts}
      />
      {!setup && (
        <div className="space-y-3 border-t border-line pt-6">
          <form action={signOut}>
            <button className="btn-secondary w-full">Sign out</button>
          </form>
          <form action={deleteAccount}>
            <ConfirmButton
              className="btn-danger w-full"
              message="Delete your account? This removes your profile, contact info, trips, and ride memberships. It can't be undone."
              pendingText="Deleting…"
            >
              Delete my account
            </ConfirmButton>
          </form>
        </div>
      )}
    </div>
  );
}

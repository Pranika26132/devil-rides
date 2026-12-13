import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { isProfileComplete, PROFILE_SELECT, requireUser, safeNext } from "@/lib/auth";
import ConfirmButton from "@/components/ConfirmButton";
import { VerifiedBadge } from "@/components/VerifiedBadge";
import { signOut } from "../login/actions";
import { deleteAccount } from "./actions";
import ProfileForm from "./ProfileForm";
import type { ContactMethod, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const sp = await searchParams;
  const { supabase, user } = await requireUser("/profile");
  const [{ data: profile, error: profileError }, { data: contactRows }] = await Promise.all([
    supabase.from("profiles").select(PROFILE_SELECT).eq("id", user.id).maybeSingle<Profile>(),
    supabase.from("contact_methods").select("user_id, kind, value, shared").eq("user_id", user.id).returns<ContactMethod[]>(),
  ]);

  if (profileError) throw new Error(profileError.message);
  const contacts = contactRows ?? [];
  const setup = !isProfileComplete(profile, contacts.length);
  // Setup is one-time: a finished profile sent here for setup goes straight on.
  if (!setup && sp.setup === "1" && typeof sp.next === "string") redirect(safeNext(sp.next));
  const phone = contacts.find((c) => c.kind === "phone")?.value ?? "";
  const instagram = contacts.find((c) => c.kind === "instagram")?.value ?? "";
  const nextParam = typeof sp.next === "string" ? sp.next : "";
  // A guest who just verified may still carry a guest token for a while; the database knows.
  const verified = !!profile?.verified || !user.isAnonymous;
  const email = user.email || contacts.find((c) => c.kind === "duke_email")?.value || "";

  const errors: Record<string, string> = {
    delete: "We couldn't delete your account. Please try again.",
    "delete-config": "Account deletion isn't set up yet (missing SUPABASE_SECRET_KEY on the server).",
  };
  const error = typeof sp.error === "string" ? errors[sp.error] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">{setup ? "Almost done" : "Your profile"}</h1>
        <p className="mt-1 text-muted">
          {setup ? "Your first name and a way for your ride group to reach you." : verified ? email : "Guest account"}
        </p>
        {!setup && (
          <p className="mt-2">
            <VerifiedBadge verified={verified} />
          </p>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      {!setup && !verified && (
        <div className="notice space-y-2">
          <p>Verify your Duke email so others know you&apos;re a Duke student. You keep this account, your rides and your profile.</p>
          <Link href="/verify" className="btn-primary w-full">
            Verify now
          </Link>
        </div>
      )}
      <ProfileForm
        setup={setup}
        next={setup ? safeNext(nextParam, "/my") : nextParam ? safeNext(nextParam) : ""}
        email={email}
        verified={verified}
        firstName={profile?.first_name ?? ""}
        phone={phone}
        instagram={instagram}
        contactsVerifiedOnly={!!profile?.contacts_verified_only}
      />
      {!setup && (
        <div className="space-y-3 border-t border-line pt-6">
          <form action={signOut}>
            {verified ? (
              <button className="btn-secondary w-full">Sign out</button>
            ) : (
              <ConfirmButton
                className="btn-secondary w-full"
                message="You're using a guest account with no email. If you sign out, you can't get back into it or its rides. Verify your Duke email first to keep them. Sign out anyway?"
                pendingText="Signing out…"
              >
                Sign out
              </ConfirmButton>
            )}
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

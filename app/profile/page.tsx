import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { isProfileComplete, requireUser, safeNext } from "@/lib/auth";
import ConfirmButton from "@/components/ConfirmButton";
import { signOut } from "../login/actions";
import { deleteAccount } from "./actions";
import ProfileForm from "./ProfileForm";
import type { ContactMethod, Profile } from "@/lib/types";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage({ searchParams }: PageProps<"/profile">) {
  const sp = await searchParams;
  const { supabase, user } = await requireUser("/profile");
  const [{ data: profile, error: profileError }, { data: contactRows }] = await Promise.all([
    supabase.from("profiles").select("id, first_name, class_year").eq("id", user.id).maybeSingle<Profile>(),
    supabase.from("contact_methods").select("user_id, kind, value, shared").eq("user_id", user.id).returns<ContactMethod[]>(),
  ]);

  if (profileError) throw new Error(profileError.message);
  const setup = !isProfileComplete(profile);
  // Setup is one-time: a finished profile sent here for setup goes straight on.
  if (!setup && sp.setup === "1" && typeof sp.next === "string") redirect(safeNext(sp.next));
  const phone = (contactRows ?? []).find((c) => c.kind === "phone")?.value ?? "";
  const nextParam = typeof sp.next === "string" ? sp.next : "";

  const errors: Record<string, string> = {
    delete: "We couldn't delete your account. Please try again.",
    "delete-config": "Account deletion isn't set up yet (missing SUPABASE_SECRET_KEY on the server).",
  };
  const error = typeof sp.error === "string" ? errors[sp.error] : undefined;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="title">{setup ? "Almost done" : "Your profile"}</h1>
        <p className="mt-1 text-muted">{setup ? "Just two things." : user.email}</p>
      </div>
      {error && <p className="error">{error}</p>}
      <ProfileForm
        setup={setup}
        next={setup ? safeNext(nextParam, "/my") : nextParam ? safeNext(nextParam) : ""}
        email={user.email}
        firstName={profile?.first_name ?? ""}
        phone={phone}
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

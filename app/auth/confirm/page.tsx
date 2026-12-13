import type { Metadata } from "next";
import Link from "next/link";
import { safeNext } from "@/lib/auth";
import { confirmSignIn } from "./actions";

export const metadata: Metadata = { title: "Finish signing in" };

export default async function ConfirmPage({ searchParams }: PageProps<"/auth/confirm">) {
  const sp = await searchParams;
  const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
  const tokenHash = str(sp.token_hash);
  const code = str(sp.code);
  const type = str(sp.type) || "email";
  const next = safeNext(str(sp.next));

  if (!tokenHash && !code) {
    return (
      <div className="card space-y-4">
        <p>This sign-in link is incomplete.</p>
        <Link href="/login" className="btn-primary w-full">
          Back to sign in
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-[-0.02em] text-navy">Almost there</h1>
      <form action={confirmSignIn} className="card space-y-4">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="next" value={next} />
        <p className="text-muted">Tap below to finish signing in.</p>
        <button className="btn-primary w-full">Sign me in</button>
      </form>
    </div>
  );
}

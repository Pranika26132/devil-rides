import type { Metadata, Viewport } from "next";
import { Source_Sans_3, Source_Serif_4 } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { cookies } from "next/headers";
import NavBar from "@/components/NavLinks";
import VerifyBanner from "@/components/VerifyBanner";
import { VERIFY_BANNER_COOKIE } from "@/lib/constants";
import { getSessionUser } from "@/lib/auth";
import { APP_NAME, PRODUCTION_URL } from "@/lib/config";

const DESCRIPTION = "Split Ubers to RDU, Amtrak and the bus station with Duke students.";
import "./globals.css";

const sans = Source_Sans_3({ variable: "--font-source-sans", subsets: ["latin"] });
const serif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], weight: ["600", "700"] });

export const metadata: Metadata = {
  metadataBase: new URL(PRODUCTION_URL),
  title: { default: APP_NAME, template: `%s · ${APP_NAME}` },
  description: DESCRIPTION,
  openGraph: { title: APP_NAME, description: DESCRIPTION, url: PRODUCTION_URL, siteName: APP_NAME, type: "website" },
  twitter: { card: "summary_large_image", title: APP_NAME, description: DESCRIPTION },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

/** Signed out, a verified account, or a guest (who gets the verify banner). */
async function sessionKind(): Promise<"none" | "verified" | "guest"> {
  try {
    const { supabase, user } = await getSessionUser();
    if (!user) return "none";
    if (!user.isAnonymous) return "verified";
    // Just verified but this browser still has the guest token? The database knows.
    const { data } = await supabase.from("profiles").select("verified").eq("id", user.id).maybeSingle<{ verified: boolean }>();
    return data?.verified ? "verified" : "guest";
  } catch {
    return "none";
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [kind, cookieStore] = await Promise.all([sessionKind(), cookies()]);
  const bannerDismissed = cookieStore.get(VERIFY_BANNER_COOKIE)?.value === "1";
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <NavBar signedIn={kind !== "none"} guest={kind === "guest"} />
        {kind === "guest" && !bannerDismissed && <VerifyBanner />}
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-14">{children}</main>
        <footer className="border-t border-line px-4 py-6 text-center text-sm leading-relaxed text-muted">
          Not affiliated with Duke University, Uber, or Lyft. Use your judgment when riding with others.
        </footer>
        <Analytics />
      </body>
    </html>
  );
}

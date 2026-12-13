import type { Metadata, Viewport } from "next";
import { Source_Sans_3, Source_Serif_4 } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import NavBar from "@/components/NavLinks";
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

async function isSignedIn(): Promise<boolean> {
  try {
    return !!(await getSessionUser()).user;
  } catch {
    return false;
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const signedIn = await isSignedIn();
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <NavBar signedIn={signedIn} />
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 pt-6 pb-14">{children}</main>
        <footer className="border-t border-line px-4 py-6 text-center text-sm leading-relaxed text-muted">
          Not affiliated with Duke University, Uber, or Lyft. Use your judgment when riding with others.
        </footer>
        <Analytics />
      </body>
    </html>
  );
}

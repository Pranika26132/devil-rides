import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/next";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: `${APP_NAME}: ${APP_TAGLINE}`, template: `%s · ${APP_NAME}` },
  description: "Find other Duke students heading to RDU, Amtrak, or the bus station at the same time, and split the Uber/Lyft.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#00539b",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-10 border-b border-line bg-white/90 backdrop-blur">
          <nav className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
            <Link href="/" className="text-xl font-extrabold tracking-tight text-duke-navy">
              {APP_NAME}
            </Link>
            <div className="flex items-center gap-1 text-sm font-semibold">
              <Link href="/trip/new" className="rounded-lg px-3 py-2 text-duke hover:bg-duke-50">
                + Trip
              </Link>
              <Link href="/my" className="rounded-lg px-3 py-2 text-ink hover:bg-duke-50">
                My rides
              </Link>
              <Link href="/profile" className="rounded-lg px-3 py-2 text-ink hover:bg-duke-50">
                Profile
              </Link>
            </div>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-line bg-white px-4 py-6 text-center text-xs leading-relaxed text-muted">
          Not affiliated with Duke University, Uber, or Lyft. Use your judgment when riding with others.
        </footer>
        <Analytics />
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Archivo, IBM_Plex_Mono } from "next/font/google";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/next";
import NavLinks from "@/components/NavLinks";
import { APP_NAME, APP_TAGLINE, PRODUCTION_URL } from "@/lib/config";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  metadataBase: new URL(PRODUCTION_URL),
  title: { default: `${APP_NAME}: ${APP_TAGLINE}`, template: `%s · ${APP_NAME}` },
  description: "Find other Duke students heading to RDU, Amtrak, or the bus station at the same time, and split the Uber/Lyft.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1d3a",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${archivo.variable} ${plexMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <header className="sticky top-0 z-10 bg-navy text-board">
          <nav className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
            <Link
              href="/"
              className="text-[1.05rem] font-extrabold uppercase tracking-[0.08em] [font-stretch:115%]"
            >
              {APP_NAME}
            </Link>
            <NavLinks />
          </nav>
        </header>
        <main className="mx-auto w-full max-w-xl flex-1 px-4 pt-6 pb-12">{children}</main>
        <footer className="border-t border-line px-4 py-6 text-center text-xs leading-relaxed text-muted">
          Not affiliated with Duke University, Uber, or Lyft. Use your judgment when riding with others.
        </footer>
        <Analytics />
      </body>
    </html>
  );
}

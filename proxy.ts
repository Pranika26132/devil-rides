import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE_OPTIONS } from "./lib/supabase/cookies";

// Pages anyone can open without signing in. Browsing rides is open; joining
// or posting makes a guest account (/start) if there's no session yet.
const PUBLIC_EXACT = ["/", "/login", "/start", "/trip/new", "/rides", "/rides/all", "/opengraph-image", "/twitter-image"];
const PUBLIC_PREFIX = ["/auth/"];

function isPublic(pathname: string) {
  return PUBLIC_EXACT.includes(pathname) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p));
}

/**
 * Runs before every page and server action: refreshes the Supabase session
 * (new access token when it's near expiry, cookies re-stamped for 400 days)
 * and sends signed-out visitors to /login. It never signs anyone out; only
 * "Log out" does.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response; // not configured yet; pages show a setup error

  const supabase = createServerClient(url, key, {
    cookieOptions: AUTH_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          // Keep the long lifetime even if a library default changes; maxAge 0 (log out) passes through.
          response.cookies.set(name, value, { ...options, ...(options.maxAge === 0 ? {} : { maxAge: AUTH_COOKIE_OPTIONS.maxAge }) });
        }
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  // Do not put code between createServerClient and getClaims().
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims;

  const { pathname, search } = request.nextUrl;

  // A sign-in link that landed somewhere else (e.g. Supabase fell back to the
  // Site URL): forward it to the page that finishes sign-in.
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  if (tokenHash && !pathname.startsWith("/auth/confirm")) {
    const confirm = request.nextUrl.clone();
    confirm.pathname = "/auth/confirm";
    const type = request.nextUrl.searchParams.get("type") ?? "email";
    confirm.search = `?token_hash=${encodeURIComponent(tokenHash)}&type=${encodeURIComponent(type)}`;
    return NextResponse.redirect(confirm);
  }
  if (!signedIn && !isPublic(pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(login);
  }

  return response;
}

export const config = {
  matcher: [
    // Everything except static files, images and the link-preview images.
    "/((?!_next/static|_next/image|favicon.ico|opengraph-image|twitter-image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

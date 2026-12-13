// Pages anyone can open without signing in. Browsing rides is open; joining
// or posting makes a guest account (/start) if there's no session yet.
const PUBLIC_EXACT = ["/", "/login", "/start", "/trip/new", "/rides", "/rides/all", "/opengraph-image", "/twitter-image"];
const PUBLIC_PREFIX = ["/auth/"];
// A ride's own page: anyone can see the summary and join from it (never contact info).
const PUBLIC_PATTERN = [/^\/rides\/[0-9a-f-]{36}$/i];

export function isPublic(pathname: string): boolean {
  return PUBLIC_EXACT.includes(pathname) || PUBLIC_PREFIX.some((p) => pathname.startsWith(p)) || PUBLIC_PATTERN.some((re) => re.test(pathname));
}

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeNext, encodeNext, LINK_TTL_MS, parsePending } from "../login";
import { confirmFlow, confirmUrl, isSignedInFlow, startLoginFlow, type CookieSession, type OtpSender } from "../login-flow";

const SITE = "https://devilrides.app";

describe("where you were travels in the link", () => {
  it("round-trips paths with queries", () => {
    for (const p of ["/rides?dest=rdu&date=2026-12-14&time=08%3A00", "/rides/all?to=bus", "/trip/new"]) {
      expect(decodeNext(encodeNext(p))).toBe(p);
      expect(encodeNext(p)).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });
  it("rejects anything that isn't a same-site path", () => {
    expect(decodeNext(encodeNext("//evil.com"))).toBeUndefined();
    expect(decodeNext(encodeNext("https://evil.com"))).toBeUndefined();
    expect(decodeNext("3f2a9c1e-7b4d-4e8a-9f10-2c3d4e5f6a7b")).toBeUndefined(); // old request-id links
    expect(decodeNext("!!!")).toBeUndefined();
  });
  it("builds /auth/confirm, adding the path only when it isn't the default", () => {
    expect(confirmUrl(SITE, "/my")).toBe(`${SITE}/auth/confirm`);
    expect(confirmUrl(SITE, "/rides/all")).toBe(`${SITE}/auth/confirm/${encodeNext("/rides/all")}`);
  });
});

describe("parsePending", () => {
  const entry = { email: "a@duke.edu", next: "/rides?x=1", sentAt: 1_000 };
  it("reads a valid entry for up to an hour", () => {
    expect(parsePending(JSON.stringify(entry), 1_000 + LINK_TTL_MS - 1)).toEqual(entry);
    expect(parsePending(JSON.stringify(entry), 1_000 + LINK_TTL_MS)).toBeNull();
  });
  it("keeps the signed-in mark and rejects junk", () => {
    expect(parsePending(JSON.stringify({ ...entry, signedIn: true }), 2_000)?.signedIn).toBe(true);
    expect(parsePending("{not json", 0)).toBeNull();
    expect(parsePending(JSON.stringify({ email: "a@duke.edu" }), 0)).toBeNull();
    expect(parsePending(JSON.stringify({ ...entry, next: "//evil.com" }), 2_000)?.next).toBe("/my");
  });
});

// ── Server flow against a fake Supabase ──────────────────────────────────────

function fakeSupabase() {
  const outbox: { email: string; redirectTo: string; tokenHash: string }[] = [];
  const tokens = new Map<string, { email: string; used: boolean }>();
  const anon: OtpSender = {
    auth: {
      async signInWithOtp({ email, options }) {
        const tokenHash = crypto.randomUUID();
        tokens.set(tokenHash, { email, used: false });
        outbox.push({ email, redirectTo: options.emailRedirectTo, tokenHash });
        return { data: {}, error: null };
      },
    },
  };
  /** One browser's cookie jar. */
  const browser = () => {
    const jar: { email: string | null } = { email: null };
    const client: CookieSession = {
      auth: {
        async verifyOtp({ token_hash }) {
          const t = tokens.get(token_hash);
          if (!t || t.used) return { data: { user: null }, error: { message: "Email link is invalid or has expired" } };
          t.used = true;
          jar.email = t.email;
          return { data: { user: { email: t.email } }, error: null };
        },
        async getClaims() {
          return { data: jar.email ? { claims: { email: jar.email } } : null, error: null };
        },
        async signOut() {
          jar.email = null;
        },
      },
    };
    return { jar, client };
  };
  return { outbox, tokens, anon, browser };
}

describe("sign-in flow", () => {
  it("emails a link back to where you were; tapping signs in that device", async () => {
    const s = fakeSupabase();
    expect(await startLoginFlow({ anon: s.anon, siteUrl: SITE }, "Alex@Duke.edu", "/rides/all?to=rdu")).toEqual({ ok: true, email: "alex@duke.edu" });
    const link = s.outbox[0];
    expect(link.redirectTo).toBe(`${SITE}/auth/confirm/${encodeNext("/rides/all?to=rdu")}`);
    const phone = s.browser();
    expect(await isSignedInFlow({ cookie: phone.client })).toBe(false);
    expect(await confirmFlow({ cookie: phone.client }, link.tokenHash, "email")).toEqual({ ok: true });
    expect(await isSignedInFlow({ cookie: phone.client })).toBe(true);
  });

  it("a used or bad link gives a clear error", async () => {
    const s = fakeSupabase();
    await startLoginFlow({ anon: s.anon, siteUrl: SITE }, "sam@duke.edu");
    const tok = s.outbox[0].tokenHash;
    await confirmFlow({ cookie: s.browser().client }, tok, "email");
    expect(await confirmFlow({ cookie: s.browser().client }, tok, "email")).toEqual({
      ok: false,
      error: "That sign-in link has expired or was already used.",
    });
    expect(await confirmFlow({ cookie: s.browser().client }, "", "email")).toEqual({ ok: false, error: "This sign-in link is incomplete." });
  });

  it("is @duke.edu only", async () => {
    const s = fakeSupabase();
    expect(await startLoginFlow({ anon: s.anon, siteUrl: SITE }, "someone@gmail.com")).toEqual({
      ok: false,
      error: "Please use your @duke.edu email address.",
    });
    expect(s.outbox).toHaveLength(0);
    s.tokens.set("odd", { email: "x@alumni.duke.edu", used: false });
    const b = s.browser();
    expect((await confirmFlow({ cookie: b.client }, "odd", "email")).ok).toBe(false);
    expect(b.jar.email).toBeNull();
  });
});

describe("the email template", () => {
  const html = readFileSync(path.resolve(import.meta.dirname, "../../supabase/email-templates/sign-in.html"), "utf8");
  const render = (redirectTo: string) =>
    new URL(
      html
        .replace(/\{\{ \.RedirectTo \}\}/g, redirectTo)
        .replace(/\{\{ \.TokenHash \}\}/g, "tok123")
        .match(/href="([^"]+)"/)![1]
        .replace(/&amp;/g, "&"),
    );
  it("links to the confirm page with the token, for both link shapes", () => {
    for (const next of ["/my", "/rides?dest=rdu&date=2026-12-14"]) {
      const url = render(confirmUrl(SITE, next));
      expect(url.origin).toBe(SITE);
      expect(url.searchParams.get("token_hash")).toBe("tok123");
      expect(url.searchParams.get("type")).toBe("email");
      const seg = url.pathname.replace(/^\/auth\/confirm\/?/, "");
      expect(seg ? decodeNext(seg) : "/my").toBe(next);
    }
    expect(html).not.toMatch(/\{\{ \.Token \}\}/); // no code
    expect(html).toMatch(/1 hour/);
  });
});

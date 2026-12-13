// End-to-end test of cross-device sign-in: the real server functions
// (lib/login-flow.ts) against the real migrations in an in-memory Postgres.
// Supabase Auth (sending/verifying links, sessions) is faked.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  approveOtherDeviceFlow,
  confirmHereFlow,
  pollLoginFlow,
  startLoginFlow,
  type CookieSession,
  type OtpSender,
  type OtpVerifier,
  type RpcClient,
} from "../../lib/login-flow";

const SHIM = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as
    $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  grant usage on schema public, auth to anon, authenticated;
  grant execute on all functions in schema auth to anon, authenticated;
`;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(SHIM);
  const dir = path.resolve(import.meta.dirname, "../migrations");
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(path.join(dir, f), "utf8"));
});

// ── Fake Supabase ────────────────────────────────────────────────────────────

const users: Record<string, string> = {}; // email → uid
const uidFor = (email: string) => (users[email] ??= crypto.randomUUID());
const emailOfUid = (uid: string) => Object.entries(users).find(([, u]) => u === uid)?.[0];

/** Emails "sent": the link's redirect URL and a one-time token hash. */
let outbox: { email: string; redirectTo: string; tokenHash: string }[] = [];
const tokens = new Map<string, { email: string; used: boolean }>();

/** Run an RPC as anon, or as the user owning an access token ("acc:<uid>"). */
function rpcClient(accessToken?: string): RpcClient {
  return {
    async rpc(fn, args) {
      await db.exec("reset role");
      const uid = accessToken?.replace(/^acc:/, "") ?? "";
      const claims = uid ? JSON.stringify({ sub: uid, email: emailOfUid(uid) }) : "";
      await db.query("select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [uid, claims]);
      await db.exec(`set role ${uid ? "authenticated" : "anon"}`);
      try {
        const names = Object.keys(args);
        const call = `public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(", ")})`;
        const values = names.map((n) => args[n]);
        if (fn === "claim_login_request") return { data: (await db.query(`select * from ${call}`, values)).rows, error: null };
        const { rows } = await db.query<{ v: unknown }>(`select ${call} as v`, values);
        return { data: rows[0].v, error: null };
      } catch (e) {
        return { data: null, error: { message: (e as Error).message } };
      } finally {
        await db.exec("reset role");
      }
    },
  };
}

const anon: RpcClient & OtpSender = {
  ...rpcClient(),
  auth: {
    async signInWithOtp({ email, options }) {
      const tokenHash = crypto.randomUUID();
      tokens.set(tokenHash, { email, used: false });
      outbox.push({ email, redirectTo: options.emailRedirectTo, tokenHash });
      return { data: {}, error: null };
    },
  },
};

/** verifyOtp: one-time; returns a session for the link's owner. */
const verifier: OtpVerifier = {
  auth: {
    async verifyOtp({ token_hash }) {
      const t = tokens.get(token_hash);
      if (!t || t.used) return { data: { session: null, user: null }, error: { message: "Email link is invalid or has expired" } };
      t.used = true;
      const uid = uidFor(t.email);
      return { data: { session: { access_token: `acc:${uid}`, refresh_token: `ref:${uid}` }, user: { email: t.email } }, error: null };
    },
  },
};

/** One browser's cookie jar. */
function browser() {
  const jar: { session: { access_token: string; refresh_token: string } | null } = { session: null };
  const email = () => (jar.session ? emailOfUid(jar.session.access_token.replace(/^acc:/, "")) : undefined);
  const client: CookieSession & OtpVerifier = {
    auth: {
      async getClaims() {
        return { data: jar.session ? { claims: { email: email() } } : null, error: null };
      },
      async setSession(s) {
        jar.session = s;
        return { data: { user: { email: email() } }, error: null };
      },
      async signOut() {
        jar.session = null;
      },
      async verifyOtp(args) {
        const r = await verifier.auth.verifyOtp(args);
        if (r.data.session) jar.session = r.data.session;
        return r;
      },
    },
  };
  return { jar, email, client };
}

const SITE = "https://devilrides.app";
const lastLink = () => outbox[outbox.length - 1];

beforeEach(async () => {
  outbox = [];
  await db.query("delete from public.login_requests");
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe("sign-in on another device", () => {
  it("laptop waits, phone approves, laptop gets the session; phone stays signed out", async () => {
    const laptop = browser();
    const start = await startLoginFlow({ anon, siteUrl: SITE }, "Alex@Duke.edu");
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    expect(lastLink()).toMatchObject({ email: "alex@duke.edu", redirectTo: `${SITE}/auth/confirm/${start.id}` });

    expect(await pollLoginFlow({ anon, cookie: laptop.client }, start.id, start.secret)).toBe("pending");

    const approved = await approveOtherDeviceFlow({ stateless: verifier, authedAs: rpcClient }, start.id, lastLink().tokenHash, "email");
    expect(approved).toEqual({ ok: true });

    expect(await pollLoginFlow({ anon, cookie: laptop.client }, start.id, start.secret)).toBe("done");
    expect(laptop.email()).toBe("alex@duke.edu");
  });

  it("only the browser holding the secret can claim it, and only once", async () => {
    const start = await startLoginFlow({ anon, siteUrl: SITE }, "sam@duke.edu");
    if (!start.ok) throw new Error(start.error);
    await approveOtherDeviceFlow({ stateless: verifier, authedAs: rpcClient }, start.id, lastLink().tokenHash, "email");

    const attacker = browser();
    expect(await pollLoginFlow({ anon, cookie: attacker.client }, start.id, "guess".repeat(10))).toBe("invalid");
    expect(attacker.jar.session).toBeNull();

    const laptop = browser();
    expect(await pollLoginFlow({ anon, cookie: laptop.client }, start.id, start.secret)).toBe("done");

    const copy = browser(); // the secret again, from somewhere else: already used
    expect(await pollLoginFlow({ anon, cookie: copy.client }, start.id, start.secret)).toBe("expired");
    expect(copy.jar.session).toBeNull();
  });

  it("a link can't approve someone else's request", async () => {
    const victim = await startLoginFlow({ anon, siteUrl: SITE }, "jo@duke.edu");
    if (!victim.ok) throw new Error(victim.error);
    await startLoginFlow({ anon, siteUrl: SITE }, "sam@duke.edu");
    const samsLink = lastLink();
    const r = await approveOtherDeviceFlow({ stateless: verifier, authedAs: rpcClient }, victim.id, samsLink.tokenHash, "email");
    expect(r.ok).toBe(false);
    expect(await pollLoginFlow({ anon, cookie: browser().client }, victim.id, victim.secret)).toBe("pending");
  });

  it("the link works once: approve OR sign in on the phone, not both", async () => {
    const start = await startLoginFlow({ anon, siteUrl: SITE }, "alex@duke.edu");
    if (!start.ok) throw new Error(start.error);
    const link = lastLink().tokenHash;
    const phone = browser();
    expect(await confirmHereFlow({ cookie: phone.client }, link, "email")).toEqual({ ok: true });
    expect(phone.email()).toBe("alex@duke.edu");
    const r = await approveOtherDeviceFlow({ stateless: verifier, authedAs: rpcClient }, start.id, link, "email");
    expect(r.ok).toBe(false);
  });

  it("expired requests can't be approved", async () => {
    const start = await startLoginFlow({ anon, siteUrl: SITE }, "alex@duke.edu");
    if (!start.ok) throw new Error(start.error);
    await db.query("update public.login_requests set expires_at = now() - interval '1 second'");
    const r = await approveOtherDeviceFlow({ stateless: verifier, authedAs: rpcClient }, start.id, lastLink().tokenHash, "email");
    expect(r.ok).toBe(false);
    expect(await pollLoginFlow({ anon, cookie: browser().client }, start.id, start.secret)).toBe("expired");
  });
});

describe("sign-in in the same browser", () => {
  it("the link page signs in; the waiting tab sees the session and continues", async () => {
    const b = browser();
    const start = await startLoginFlow({ anon, siteUrl: SITE }, "jo@duke.edu");
    if (!start.ok) throw new Error(start.error);
    expect(await pollLoginFlow({ anon, cookie: b.client }, start.id, start.secret)).toBe("pending");
    expect(await confirmHereFlow({ cookie: b.client }, lastLink().tokenHash, "email")).toEqual({ ok: true });
    expect(await pollLoginFlow({ anon, cookie: b.client }, start.id, start.secret)).toBe("done");
  });
});

describe("@duke.edu only", () => {
  it("won't start a sign-in for other addresses", async () => {
    const r = await startLoginFlow({ anon, siteUrl: SITE }, "someone@gmail.com");
    expect(r).toEqual({ ok: false, error: "Please use your @duke.edu email address." });
    expect(outbox).toHaveLength(0);
  });

  it("signs out a non-Duke session that somehow verified", async () => {
    tokens.set("odd", { email: "x@alumni.duke.edu", used: false });
    const b = browser();
    const r = await confirmHereFlow({ cookie: b.client }, "odd", "email");
    expect(r.ok).toBe(false);
    expect(b.jar.session).toBeNull();
  });
});

describe("the email template", () => {
  it("links to /auth/confirm/<request id> so another device can approve", async () => {
    const start = await startLoginFlow({ anon, siteUrl: SITE }, "alex@duke.edu");
    if (!start.ok) throw new Error(start.error);
    const html = readFileSync(path.resolve(import.meta.dirname, "../email-templates/sign-in.html"), "utf8");
    // Render like Supabase: {{ .RedirectTo }} is our emailRedirectTo.
    const rendered = html.replace(/\{\{ \.RedirectTo \}\}/g, lastLink().redirectTo).replace(/\{\{ \.TokenHash \}\}/g, "tok123");
    const href = rendered.match(/href="([^"]+)"/)?.[1];
    expect(href).toBeDefined();
    const url = new URL(href!.replace(/&amp;/g, "&"));
    expect(url.origin).toBe(SITE);
    expect(url.pathname).toBe(`/auth/confirm/${start.id}`);
    expect(url.searchParams.get("token_hash")).toBe("tok123");
    expect(url.searchParams.get("type")).toBe("email");
    expect(html).not.toMatch(/\{\{ \.Token \}\}/); // no code
  });
});

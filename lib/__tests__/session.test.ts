import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("../supabase/server", () => ({ createClient: vi.fn() }));

const { AUTH_COOKIE_MAX_AGE, AUTH_COOKIE_OPTIONS } = await import("../supabase/cookies");
const { isProfileComplete } = await import("../auth");

describe("staying signed in", () => {
  it("auth cookies last 400 days (the browser maximum)", () => {
    expect(AUTH_COOKIE_MAX_AGE).toBe(400 * 24 * 60 * 60);
    expect(AUTH_COOKIE_OPTIONS).toMatchObject({ path: "/", sameSite: "lax", httpOnly: true, maxAge: AUTH_COOKIE_MAX_AGE });
  });
});

describe("profile setup is one-time", () => {
  it("is complete once there's a first name", () => {
    expect(isProfileComplete({ first_name: "Alex" })).toBe(true);
    expect(isProfileComplete({ first_name: "  " })).toBe(false);
    expect(isProfileComplete(null)).toBe(false);
    expect(isProfileComplete(undefined)).toBe(false);
  });
});

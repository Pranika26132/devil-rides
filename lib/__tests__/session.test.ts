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
  it("is complete once there's a first name and at least one contact method", () => {
    expect(isProfileComplete({ first_name: "Alex" }, 1)).toBe(true);
    expect(isProfileComplete({ first_name: "Alex" }, 0)).toBe(false);
    expect(isProfileComplete({ first_name: "  " }, 2)).toBe(false);
    expect(isProfileComplete(null, 1)).toBe(false);
    expect(isProfileComplete(undefined, 0)).toBe(false);
  });
});

describe("instagram handles", () => {
  it("normalizes handles and profile links", async () => {
    const { normalizeInstagram } = await import("../contacts");
    expect(normalizeInstagram("@Blue.Devil")).toBe("@blue.devil");
    expect(normalizeInstagram("https://www.instagram.com/blue_devil/?hl=en")).toBe("@blue_devil");
    expect(normalizeInstagram("not a handle!")).toBeNull();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { siteUrl } from "../env";

afterEach(() => vi.unstubAllEnvs());

describe("siteUrl (sign-in link base)", () => {
  it("always uses devilrides.app on Vercel production, even with a stale env var", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://devil-rides.vercel.app");
    expect(siteUrl()).toBe("https://devilrides.app");
  });
  it("uses the preview URL on preview deploys", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    vi.stubEnv("VERCEL_URL", "devil-rides-abc.vercel.app");
    expect(siteUrl()).toBe("https://devil-rides-abc.vercel.app");
  });
  it("falls back to localhost and strips trailing slashes", () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("VERCEL_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(siteUrl()).toBe("http://localhost:3000");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3001/");
    expect(siteUrl()).toBe("http://localhost:3001");
  });
});

import { describe, expect, it } from "vitest";
import { isUuid, matchCode, parsePending } from "../login";

const id = "3f2a9c1e-7b4d-4e8a-9f10-2c3d4e5f6a7b";

describe("matchCode", () => {
  it("is 4 digits and the same for the same request", () => {
    expect(matchCode(id)).toMatch(/^\d{4}$/);
    expect(matchCode(id)).toBe(matchCode(id.toUpperCase()));
  });
  it("differs between requests", () => {
    const codes = new Set(Array.from({ length: 50 }, (_, i) => matchCode(`3f2a9c1e-7b4d-4e8a-9f10-2c3d4e5f6a${String(i).padStart(2, "0")}`)));
    expect(codes.size).toBeGreaterThan(45);
  });
});

describe("parsePending", () => {
  const entry = { id, secret: "s".repeat(43), email: "a@duke.edu", next: "/rides?x=1", expiresAt: 2_000 };
  it("reads a valid, unexpired entry", () => {
    expect(parsePending(JSON.stringify(entry), 1_000)).toEqual(entry);
  });
  it("rejects expired, malformed or missing entries", () => {
    expect(parsePending(JSON.stringify(entry), 2_000)).toBeNull();
    expect(parsePending("{not json", 0)).toBeNull();
    expect(parsePending(JSON.stringify({ id }), 0)).toBeNull();
    expect(parsePending(null)).toBeNull();
  });
  it("defaults next to /my", () => {
    expect(parsePending(JSON.stringify({ ...entry, next: undefined }), 0)?.next).toBe("/my");
  });
});

describe("isUuid", () => {
  it("accepts request ids only", () => {
    expect(isUuid(id)).toBe(true);
    expect(isUuid("../etc")).toBe(false);
  });
});

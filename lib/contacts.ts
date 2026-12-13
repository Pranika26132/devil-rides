// Contact-method helpers shared by the profile form and the ride page.

/** "@Blue.Devil" or "instagram.com/blue.devil/" → "@blue.devil"; null if it isn't a handle. */
export function normalizeInstagram(raw: string): string | null {
  const handle = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, "")
    .replace(/[/?#].*$/, "")
    .replace(/^@/, "")
    .toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(handle) ? `@${handle}` : null;
}

export function instagramUrl(handle: string): string {
  return `https://instagram.com/${handle.replace(/^@/, "")}`;
}

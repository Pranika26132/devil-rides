/** "Verified Duke student ✓" for confirmed @duke.edu accounts, "Not verified" for guests. */
export function VerifiedBadge({ verified, onNavy = false }: { verified: boolean; onNavy?: boolean }) {
  const base = "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold leading-5";
  const tone = verified
    ? onNavy
      ? "bg-amber text-navy"
      : "bg-navy text-white"
    : onNavy
      ? "border border-on-navy-muted/60 text-on-navy-muted"
      : "border border-line text-muted";
  return <span className={`${base} ${tone}`}>{verified ? "Verified Duke student ✓" : "Not verified"}</span>;
}

/** A first name with its badge. */
export function NameWithBadge({
  name,
  verified,
  onNavy = false,
  suffix,
}: {
  name: string;
  verified: boolean;
  onNavy?: boolean;
  suffix?: React.ReactNode;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span>
        {name}
        {suffix}
      </span>
      <VerifiedBadge verified={verified} onNavy={onNavy} />
    </span>
  );
}

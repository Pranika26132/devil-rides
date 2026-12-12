import Link from "next/link";

export default function NotFound() {
  return (
    <div className="card space-y-4 text-center">
      <p className="text-lg font-semibold">Page not found</p>
      <p className="text-sm text-muted">This ride may have been closed or removed.</p>
      <Link href="/my" className="btn-primary w-full">
        Go to my rides
      </Link>
    </div>
  );
}

"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const missingEnv = /environment variable/i.test(error.message);
  return (
    <div className="card space-y-4">
      <p className="text-lg font-semibold">Something went wrong</p>
      <p className="text-sm text-muted">
        {missingEnv ? error.message : "Please try again. If it keeps happening, let us know."}
      </p>
      <button onClick={reset} className="btn-primary w-full">
        Try again
      </button>
    </div>
  );
}

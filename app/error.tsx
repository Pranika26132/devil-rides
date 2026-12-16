"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const missingEnv = /environment variable/i.test(error.message);
  const missingTables = /schema cache|does not exist/i.test(error.message);
  return (
    <div className="card space-y-4">
      <p className="text-lg font-semibold">Something went wrong</p>
      <p className="text-sm text-muted">
        {missingEnv
          ? error.message
          : missingTables
            ? "The database isn't set up yet. Run the SQL in supabase/migrations/ in the Supabase SQL Editor (see docs/SETUP.md step 3)."
            : "Please try again. If it keeps happening, let us know."}
      </p>
      <button onClick={reset} className="btn-primary w-full">
        Try again
      </button>
    </div>
  );
}

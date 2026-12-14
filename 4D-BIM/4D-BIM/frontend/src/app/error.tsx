"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="max-w-md text-sm text-slate-500">{error.message}</p>
      <button onClick={reset} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm text-white">
        Try again
      </button>
    </main>
  );
}

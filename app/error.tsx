"use client";

import { useEffect } from "react";

/** Shown when a page throws. Details stay in the server log; the user gets a retry button. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <>
      <h1>Something went wrong</h1>
      <div className="error">
        This page could not be loaded. {error.digest ? `Reference: ${error.digest}.` : ""}
      </div>
      <button type="button" className="tab" onClick={reset}>
        Try again
      </button>
    </>
  );
}

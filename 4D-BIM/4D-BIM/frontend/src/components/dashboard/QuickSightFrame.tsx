"use client";

import { useEffect, useRef, useState } from "react";
import { analyticsApi } from "@/api/analytics.api";
import { errorMessage } from "@/api/errorCodes";
import { Spinner } from "@/components/ui";

/** Embeds the QuickSight dashboard (ANALYTICS_DRIVER=quicksight). Row-level security uses the construction tag. */
export function QuickSightFrame({ code, asOf }: { code: string; asOf: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const dash = useRef<{ setParameters: (p: { Name: string; Values: string[] }[]) => Promise<unknown> } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { url } = await analyticsApi.embedUrl(code);
        const { createEmbeddingContext } = await import("amazon-quicksight-embedding-sdk");
        const ctx = await createEmbeddingContext();
        if (cancelled || !ref.current) return;
        ref.current.innerHTML = "";
        dash.current = (await ctx.embedDashboard({ url, container: ref.current, height: "720px", width: "100%" })) as never;
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [code]);

  useEffect(() => {
    dash.current?.setParameters([{ Name: "asOfDate", Values: [asOf] }]).catch(() => undefined);
  }, [asOf]);

  return (
    <div>
      {loading && <Spinner className="py-10" label="Loading QuickSight…" />}
      {error && <p className="p-4 text-sm text-red-600">{error}</p>}
      <div ref={ref} />
    </div>
  );
}

import { useCallback } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { isIsoDate, setQuery } from "@/lib/url";

/** "As of" date stored in ?date= (absent = today). Survives refresh and back/forward. */
export function useDateParam(today?: string): [string, (d: string) => void] {
  const search = useSearchParams();
  const pathname = usePathname();
  const raw = search.get("date");
  const value = isIsoDate(raw) ? raw : today ?? "";
  const set = useCallback(
    (d: string) => setQuery({ date: d && d !== today ? d : null }, "replace", pathname),
    [today, pathname],
  );
  return [value, set];
}

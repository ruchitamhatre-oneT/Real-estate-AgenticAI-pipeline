/**
 * Keep page state in the URL query so refresh, bookmarks and back/forward restore the same view.
 * Uses the native History API, which Next.js keeps in sync with useSearchParams().
 *   replace: update the current entry (date slider, selection) – no history spam
 *   push:    new entry (pagination, wizard steps) – Back returns to the previous state
 */
export function setQuery(
  params: Record<string, string | number | null | undefined>,
  mode: "replace" | "push" = "replace",
  /** only write while this page is still the current one (avoids changing the next page's history entry) */
  forPath?: string,
) {
  if (typeof window === "undefined") return;
  if (forPath && normPath(window.location.pathname) !== normPath(forPath)) return;
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === undefined || v === "") url.searchParams.delete(k);
    else url.searchParams.set(k, String(v));
  }
  const next = `${url.pathname}${url.search}${url.hash}`;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next === current) return;
  if (mode === "push") window.history.pushState(null, "", next);
  else window.history.replaceState(null, "", next);
}

/** Static hosting: the browser path includes the base path and a trailing slash, usePathname() does not. */
function normPath(p: string) {
  const base = process.env.NEXT_PUBLIC_BASE_PATH || "";
  const rel = base && p.startsWith(base) ? p.slice(base.length) : p;
  return rel.replace(/\/+$/, "") || "/";
}

export function isIsoDate(v: string | null | undefined): v is string {
  return !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

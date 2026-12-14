/** One row of an Athena view. Columns depend on the view; numbers, booleans and strings are cast in lib/athena.ts. */
export type Row = Record<string, any>;

/** Result of reading a gold view. `data` is null when `error` is set. */
export interface Feed {
  data: Row[] | null;
  error: string | null;
  missing?: boolean;
}

/**
 * Rows of every feed, or the first error. Use it to guard a page that needs all its views:
 *   const r = loaded(a, b); if (!r.rows) return <ErrorBox message={r.error} />; const [aRows, bRows] = r.rows;
 */
export function loaded<const T extends readonly Feed[]>(
  ...feeds: T
): { error: string; rows: null } | { error: null; rows: { [K in keyof T]: Row[] } } {
  const failed = feeds.find((f) => f.error || !f.data);
  if (failed) return { error: failed.error ?? "No data.", rows: null };
  return { error: null, rows: feeds.map((f) => f.data) as { [K in keyof T]: Row[] } };
}

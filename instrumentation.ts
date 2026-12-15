// Runs once when the Next.js server starts. Loads the data into the cache before the first visitor arrives,
// then touches it every few minutes so expired entries are refreshed in the background (see getView).
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { warmCache } = await import("./lib/warmup");
  void warmCache(); // not awaited: the server must not wait for Athena to start accepting requests
  const every = Math.max(60_000, Number(process.env.ATHENA_CACHE_TTL_MS) || 10 * 60_000);
  setInterval(() => void warmCache(), every).unref();
}

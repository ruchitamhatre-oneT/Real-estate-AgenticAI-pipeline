import "server-only";

/**
 * Server configuration, read once from environment variables (.env locally, the host's settings in production).
 * Nothing account-specific or secret lives in code. AWS credentials are NOT read here: the AWS SDK picks them up
 * from its default chain (AWS_ACCESS_KEY_ID/SECRET/SESSION_TOKEN, AWS_PROFILE, or the host's IAM role).
 */
function required(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

function optional(name: string, fallback: string): string {
  return process.env[name]?.trim() || fallback;
}

function integer(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Environment variable ${name} must be a positive integer, got "${raw}".`);
  return n;
}

let cached: Readonly<ReturnType<typeof load>> | null = null;

function load() {
  return {
    // Netlify sets AWS_REGION itself and ignores a custom value, so a demo host can supply DASH_AWS_REGION instead.
    awsRegion: process.env.DASH_AWS_REGION?.trim() || required("AWS_REGION"),
    athena: {
      /** Athena data source of the S3 table bucket, e.g. s3tablescatalog/re-lakehouse-ot */
      dataSource: required("ATHENA_DATA_SOURCE"),
      database: optional("ATHENA_DATABASE", "gold"),
      workgroup: optional("ATHENA_WORKGROUP", "primary"),
      /** Only needed when the workgroup has no result location */
      outputS3: process.env.ATHENA_OUTPUT_S3?.trim() || undefined,
      /** Give up on a query after this long (it is then cancelled in Athena) */
      queryTimeoutMs: integer("ATHENA_QUERY_TIMEOUT_MS", 60_000),
      /** How long query results are reused before Athena is asked again */
      cacheTtlMs: integer("ATHENA_CACHE_TTL_MS", 10 * 60_000),
    },
  } as const;
}

/** Validated configuration. Throws a clear error on the first request if something is missing. */
export function config() {
  cached ??= Object.freeze(load());
  return cached;
}

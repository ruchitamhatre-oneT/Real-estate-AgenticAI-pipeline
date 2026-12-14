import { ApiError, type Envelope } from "@/types/api.types";

const BASE = "/api/v1";

type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Query;
  signal?: AbortSignal;
}

let refreshing: Promise<boolean> | null = null;
let onAuthLost: (() => void) | null = null;

/** Called when the session cannot be refreshed (redirect to login). */
export function setAuthLostHandler(fn: () => void) {
  onAuthLost = fn;
}

/** Single-flight refresh: concurrent 401s share one /auth/refresh call. */
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch(`${BASE}/auth/refresh`, { method: "POST", credentials: "include" })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        setTimeout(() => {
          refreshing = null;
        }, 0);
      });
  }
  return refreshing;
}

function buildUrl(path: string, query?: Query) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
  }
  const s = qs.toString();
  return `${BASE}${path}${s ? `?${s}` : ""}`;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = await res.json();
    if (body?.error) return new ApiError(res.status, body.error);
  } catch {
    /* not json */
  }
  return new ApiError(res.status, { code: res.status >= 500 ? "INTERNAL_ERROR" : "HTTP_ERROR", message: res.statusText || "Request failed" });
}

export async function request<T>(path: string, opts: RequestOptions = {}, retry = true): Promise<Envelope<T>> {
  const res = await fetch(buildUrl(path, opts.query), {
    method: opts.method ?? "GET",
    headers: opts.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: "include",
    signal: opts.signal,
  });

  if (res.status === 401 && retry && !path.startsWith("/auth/login") && !path.startsWith("/auth/refresh")) {
    const err = await parseError(res.clone());
    if (["AUTH_TOKEN_EXPIRED", "AUTH_REQUIRED"].includes(err.code)) {
      if (await refreshSession()) return request<T>(path, opts, false);
      onAuthLost?.();
    }
    throw err;
  }
  if (!res.ok) throw await parseError(res);
  return (await res.json()) as Envelope<T>;
}

/** Convenience: returns only `data`. */
export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  return (await request<T>(path, opts)).data;
}

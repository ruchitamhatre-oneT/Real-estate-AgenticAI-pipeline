import { ApiError } from "@/bim4d/types/api.types";

/** Fallback texts for the error codes returned by /api/4d (see lib/bim4d.ts respond()). */
const MESSAGES: Record<string, string> = {
  NOT_FOUND: "Not found.",
  STORAGE_UNAVAILABLE: "The 4D data is unavailable right now. Try again later.",
  INTERNAL_ERROR: "Something went wrong. Please try again.",
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message || MESSAGES[err.code] || MESSAGES.INTERNAL_ERROR;
  if (err instanceof Error) return err.message;
  return MESSAGES.INTERNAL_ERROR;
}
import { ApiError } from "@/types/api.types";

const MESSAGES: Record<string, string> = {
  AUTH_INVALID_CREDENTIALS: "Invalid email or password.",
  AUTH_ACCOUNT_LOCKED: "Too many failed attempts. Try again in a few minutes.",
  AUTH_REQUIRED: "Please sign in.",
  AUTH_REFRESH_INVALID: "Your session expired. Please sign in again.",
  FORBIDDEN: "You do not have permission for this action.",
  NOT_FOUND: "Not found.",
  RATE_LIMITED: "Too many requests. Please wait a moment.",
  FILE_TOO_LARGE: "The file is too large.",
  FILE_TYPE_NOT_ALLOWED: "This file type is not allowed here.",
  IMPORT_HAS_ERRORS: "The file has errors. Fix them and upload again.",
  STORAGE_UNAVAILABLE: "File storage is unavailable. Try again later.",
  QUEUE_UNAVAILABLE: "Background processing is unavailable. Try again later.",
  INTERNAL_ERROR: "Something went wrong. Please try again.",
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "VALIDATION_ERROR" && Array.isArray(err.details) && err.details.length) {
      const first = err.details[0] as { field?: string; message?: string };
      return `${err.message}: ${first.field ? `${first.field} ` : ""}${first.message ?? ""}`.trim();
    }
    return err.message || MESSAGES[err.code] || MESSAGES.INTERNAL_ERROR;
  }
  if (err instanceof Error) return err.message;
  return MESSAGES.INTERNAL_ERROR;
}

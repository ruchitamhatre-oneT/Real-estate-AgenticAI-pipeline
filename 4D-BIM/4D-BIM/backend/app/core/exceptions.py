"""Application errors. Each maps to the JSON error envelope: {error: {code, message, details, request_id}}."""
from typing import Any


class AppError(Exception):
    status_code: int = 400
    code: str = "BAD_REQUEST"
    message: str = "Bad request"

    def __init__(self, message: str | None = None, *, code: str | None = None,
                 status_code: int | None = None, details: Any = None):
        self.message = message or self.message
        self.code = code or self.code
        self.status_code = status_code or self.status_code
        self.details = details
        super().__init__(self.message)


class ValidationFailed(AppError):
    status_code, code, message = 422, "VALIDATION_ERROR", "Invalid input"


class AuthRequired(AppError):
    status_code, code, message = 401, "AUTH_REQUIRED", "Please sign in"


class TokenExpired(AppError):
    status_code, code, message = 401, "AUTH_TOKEN_EXPIRED", "Session token expired"


class InvalidCredentials(AppError):
    status_code, code, message = 401, "AUTH_INVALID_CREDENTIALS", "Invalid email or password"


class RefreshInvalid(AppError):
    status_code, code, message = 401, "AUTH_REFRESH_INVALID", "Session expired, please sign in again"


class AccountLocked(AppError):
    status_code, code, message = 423, "AUTH_ACCOUNT_LOCKED", "Too many failed attempts, try again later"


class Forbidden(AppError):
    status_code, code, message = 403, "FORBIDDEN", "You do not have permission for this action"


class NotFound(AppError):
    status_code, code, message = 404, "NOT_FOUND", "Not found"


class Conflict(AppError):
    status_code, code, message = 409, "CONFLICT", "Conflict"


class FileTooLarge(AppError):
    status_code, code, message = 413, "FILE_TOO_LARGE", "File is too large"


class FileTypeNotAllowed(AppError):
    status_code, code, message = 415, "FILE_TYPE_NOT_ALLOWED", "File type not allowed"


class ImportHasErrors(AppError):
    status_code, code, message = 422, "IMPORT_HAS_ERRORS", "The file has errors and cannot be applied"


class RateLimited(AppError):
    status_code, code, message = 429, "RATE_LIMITED", "Too many requests, slow down"


class StorageUnavailable(AppError):
    status_code, code, message = 503, "STORAGE_UNAVAILABLE", "File storage is unavailable"


class QueueUnavailable(AppError):
    status_code, code, message = 503, "QUEUE_UNAVAILABLE", "Job queue is unavailable"


class NotConfigured(AppError):
    status_code, code, message = 404, "NOT_CONFIGURED", "This feature is not configured"

"""ASGI middleware: request id + access log, security headers, origin check for unsafe methods."""
import time
import uuid

import structlog
from starlette.datastructures import Headers, MutableHeaders
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import settings
from app.core.context import request_id_var
from app.core.logging import get_logger

log = get_logger("access")

_UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}


class RequestContextMiddleware:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        headers = Headers(scope=scope)
        incoming = headers.get("x-request-id", "")
        request_id = incoming if 8 <= len(incoming) <= 64 and incoming.isalnum() else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        structlog.contextvars.bind_contextvars(request_id=request_id)
        start = time.perf_counter()
        status_holder = {"status": 500}

        async def send_wrapper(message: Message):
            if message["type"] == "http.response.start":
                status_holder["status"] = message["status"]
                h = MutableHeaders(scope=message)
                h["X-Request-ID"] = request_id
                h["X-Content-Type-Options"] = "nosniff"
                h["Referrer-Policy"] = "strict-origin-when-cross-origin"
                h["X-Frame-Options"] = "DENY"
                if settings.cookie_secure:
                    h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
            await send(message)

        try:
            # CSRF defence in depth: browsers always send Origin on cross-site unsafe requests.
            origin = headers.get("origin")
            if scope["method"] in _UNSAFE and origin and origin.rstrip("/") not in settings.cors_origin_list:
                resp = JSONResponse(
                    {"error": {"code": "FORBIDDEN", "message": "Origin not allowed",
                               "details": None, "request_id": request_id}},
                    status_code=403,
                )
                return await resp(scope, receive, send_wrapper)
            await self.app(scope, receive, send_wrapper)
        finally:
            path = scope.get("path", "")
            if path not in ("/api/v1/health", "/api/v1/ready"):
                log.info("request", method=scope["method"], path=path, status=status_holder["status"],
                         duration_ms=round((time.perf_counter() - start) * 1000, 1))
            structlog.contextvars.unbind_contextvars("request_id", "user_id")
            request_id_var.reset(token)

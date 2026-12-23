"""Private Vercel ASGI entrypoint. Lambda continues to use run.sh."""
import os

from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route


async def unavailable(request):
    return JSONResponse({"error": "MCP service not configured"}, status_code=503)


# Never expose unauthenticated MCP tools when only the dashboard is configured.
required = ("PUBLIC_URL", "COGNITO_POOL_ID", "COGNITO_CLIENT_ID", "COGNITO_DOMAIN",
            "LAKEHOUSE_ACCOUNT", "TABLE_BUCKET", "RAW_BUCKET", "ATHENA_WORKGROUP",
            "MCP_AWS_REGION", "MCP_AWS_ACCESS_KEY_ID", "MCP_AWS_SECRET_ACCESS_KEY")
def create_app():
    if not all(os.environ.get(name, "").strip() for name in required):
        return Starlette(routes=[Route("/{path:path}", unavailable, methods=["GET", "POST", "DELETE"])])

    os.environ["MCP_TRANSPORT"] = "http"
    for name in ("AWS_REGION", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        value = os.environ.get("MCP_" + name, "").strip()
        if value:
            os.environ[name] = value
        else:
            os.environ.pop(name, None)
    from re_lakehouse_server import mcp

    return mcp.streamable_http_app()


# Vercel discovers the ASGI application through this module-level assignment.
app = create_app()

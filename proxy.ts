import { NextResponse, type NextRequest } from "next/server";
import { cookieName, identity } from "@/lib/session";

export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/login" || path === "/api/session" || path === "/api/health") return NextResponse.next();
  if (await identity(request.cookies.get(cookieName)?.value)) return NextResponse.next();
  if (path.startsWith("/api/") || path.startsWith("/models/")) {
    return NextResponse.json({ message: "Sign in required" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/((?!_next/|favicon.ico).*)"] };

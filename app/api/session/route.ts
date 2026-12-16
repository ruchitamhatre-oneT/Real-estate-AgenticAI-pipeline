import { scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { NextResponse } from "next/server";
import { cookieName, issueSession, lifetime } from "@/lib/session";

const derive = promisify(scrypt);
let failures = 0;
let resetAt = 0;

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin || !["https://", "http://"].some(prefix => origin === prefix + req.headers.get("host")))
    return new Response(null, { status: 403 });
  const form = await req.formData();
  const redirect = (url: string) => NextResponse.redirect(new URL(url, origin), 303);
  if (form.get("action") === "logout") {
    const response = redirect("/login");
    response.cookies.delete(cookieName);
    return response;
  }

  const { DEMO_EMAIL: email, DEMO_PASSWORD_HASH: stored, SESSION_SECRET: secret } = process.env;
  if (!email || !stored?.match(/^[a-f0-9]{64}:[a-f0-9]{128}$/) || !secret || secret.length < 32)
    return redirect("/login?error=config");
  if (Date.now() >= resetAt) { failures = 0; resetAt = Date.now() + 60_000; }
  if (failures >= 8) return redirect("/login?error=limit");
  failures++;
  const [salt, hash] = stored.split(":");
  const password = form.get("password");
  if (typeof password !== "string" || password.length > 256 ||
      !timingSafeEqual(await derive(password, salt, 64) as Buffer, Buffer.from(hash, "hex")) ||
      String(form.get("email")).trim().toLowerCase() !== email) return redirect("/login?error=invalid");
  failures = 0;
  const response = redirect("/overview");
  response.cookies.set(cookieName, await issueSession(email), {
    httpOnly: true, sameSite: "lax", secure: origin.startsWith("https:"), path: "/", maxAge: lifetime,
  });
  return response;
}

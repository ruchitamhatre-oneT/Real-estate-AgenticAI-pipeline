import "server-only";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";

export const cookieName = "con-dash-session";
export const lifetime = 8 * 3600;

function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Missing session configuration");
  return new TextEncoder().encode(secret);
}

export function issueSession(email: string) {
  return new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(email)
    .setAudience("con-dash").setIssuedAt().setExpirationTime("8h").sign(key());
}

export async function identity(token?: string) {
  if (!token || !process.env.DEMO_EMAIL) return null;
  try {
    const { payload } = await jwtVerify(token, key(), {
      algorithms: ["HS256"], audience: "con-dash", subject: process.env.DEMO_EMAIL,
      requiredClaims: ["exp", "iat"],
    });
    return { id: payload.sub!, portfolio: "demo" as const };
  } catch {
    return null;
  }
}

export async function currentUser() {
  return identity((await cookies()).get(cookieName)?.value);
}

import { randomBytes, scryptSync } from "node:crypto";
import { writeFileSync, existsSync, readFileSync, appendFileSync } from "node:fs";

const file = ".env.local";
if (existsSync(file) && /^(DEMO_|SESSION_SECRET=)/m.test(readFileSync(file, "utf8"))) {
  throw new Error("Demo settings already exist in .env.local. Remove only the demo login settings to regenerate.");
}
const random = () => randomBytes(32).toString("hex");
const password = random().slice(0, 24);
const salt = random();
const hash = scryptSync(password, salt, 64).toString("hex");
const email = "demo@con-dash.local";
writeFileSync(".env.demo-login.txt", email + "\n" + password + "\n", {flag: "wx", mode: 0o600});
appendFileSync(file, "\nDEMO_EMAIL=" + email + "\nDEMO_PASSWORD_HASH=" + salt + ":" + hash +
  "\nSESSION_SECRET=" + random() + "\n", {mode: 0o600});
console.log("Demo configured. Save the login from .env.demo-login.txt privately, then delete that file.");

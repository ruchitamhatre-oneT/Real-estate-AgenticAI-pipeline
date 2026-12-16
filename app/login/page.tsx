import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { Building2, ArrowRight } from "lucide-react";

export default async function Login({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await currentUser()) redirect("/overview");
  const { error } = await searchParams;
  return <main className="login-screen">
    <form className="login-card" action="/api/session" method="post">
      <div className="login-brand"><Building2 size={22}/> REAL ESTATE INTELLIGENCE</div>
      <h1>Sign in to Con-dash</h1>
      <p>Access your portfolio and AI assistant.</p>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={256}/></label>
      {error && <p role="alert">{error === "config" ? "Demo login is not configured. Run npm run demo:setup." :
        error === "limit" ? "Too many attempts. Try again in a minute." : "Check your email and password."}</p>}
      <button>Sign in <ArrowRight size={17}/></button>
    </form>
  </main>;
}

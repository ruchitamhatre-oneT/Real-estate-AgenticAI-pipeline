"use client";

import { Suspense, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Building2 } from "lucide-react";
import { Alert, Button, Field, Input, PasswordInput } from "@/components/ui";
import { useLogin } from "@/features/auth/hooks/useCurrentUser";
import { errorMessage } from "@/api/errorCodes";
import { APP_NAME } from "@/lib/config";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    login.mutate(
      { email, password },
      {
        onSuccess: () => {
          const next = params.get("next");
          router.replace(next && next.startsWith("/") && !next.startsWith("//") ? next : "/");
        },
      },
    );
  };

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="flex items-center gap-2">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
          <Building2 className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-lg font-semibold">{APP_NAME}</h1>
          <p className="text-xs text-slate-500">Sign in to continue</p>
        </div>
      </div>
      {login.isError && <Alert kind="error">{errorMessage(login.error)}</Alert>}
      <Field label="Email">
        <Input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
      </Field>
      <Field label="Password">
        <PasswordInput autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <Button type="submit" className="w-full" loading={login.isPending}>
        Sign in
      </Button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 p-4">
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}

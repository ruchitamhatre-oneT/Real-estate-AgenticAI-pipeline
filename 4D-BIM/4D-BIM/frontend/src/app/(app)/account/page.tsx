"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Card, Field, PasswordInput } from "@/components/ui";
import { authApi } from "@/api/auth.api";
import { errorMessage } from "@/api/errorCodes";
import { useCurrentUser } from "@/features/auth/hooks/useCurrentUser";

export default function AccountPage() {
  const { data: user } = useCurrentUser();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const change = useMutation({
    mutationFn: () => authApi.changePassword(current, next),
    onSuccess: () => {
      window.location.href = "/login";
    },
  });
  const mismatch = confirm.length > 0 && confirm !== next;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!mismatch) change.mutate();
  };

  return (
    <main className="mx-auto w-full max-w-lg flex-1 p-6">
      <h1 className="mb-4 text-xl font-semibold">Account</h1>
      <Card className="mb-4 p-4 text-sm">
        <div className="grid grid-cols-3 gap-2">
          <span className="text-slate-500">Email</span>
          <span className="col-span-2">{user?.email}</span>
          <span className="text-slate-500">Role</span>
          <span className="col-span-2 capitalize">{user?.role}</span>
        </div>
      </Card>
      <Card title="Change password">
        <form onSubmit={submit} className="space-y-3 p-4">
          {change.isError && <Alert kind="error">{errorMessage(change.error)}</Alert>}
          <Field label="Current password">
            <PasswordInput required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </Field>
          <Field label="New password" hint="At least 8 characters">
            <PasswordInput required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </Field>
          <Field label="Repeat new password" error={mismatch ? "Passwords do not match" : undefined}>
            <PasswordInput required value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          </Field>
          <p className="text-xs text-slate-500">You will be signed out on all devices after the change.</p>
          <Button type="submit" loading={change.isPending} disabled={mismatch}>
            Change password
          </Button>
        </form>
      </Card>
    </main>
  );
}

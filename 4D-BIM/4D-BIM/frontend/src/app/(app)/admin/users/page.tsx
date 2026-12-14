"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usersApi, type UserCreate } from "@/api/users.api";
import { errorMessage } from "@/api/errorCodes";
import { Alert, Badge, Button, Card, Field, Input, PasswordInput, Select, Spinner, Table, Td, Th } from "@/components/ui";
import { toast } from "@/components/ui/toast";
import { useCurrentUser, useIsAdmin } from "@/features/auth/hooks/useCurrentUser";
import { fmtDateTime } from "@/lib/dates";
import type { Role } from "@/types/auth.types";

export default function UsersPage() {
  const isAdmin = useIsAdmin();
  const { data: me } = useCurrentUser();
  const qc = useQueryClient();
  const users = useQuery({ queryKey: ["users"], queryFn: usersApi.list, enabled: isAdmin });
  const [form, setForm] = useState<UserCreate>({ email: "", full_name: "", role: "viewer", password: "" });
  const create = useMutation({
    mutationFn: () => usersApi.create(form),
    onSuccess: () => {
      toast.success("User created");
      setForm({ email: "", full_name: "", role: "viewer", password: "" });
      qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Parameters<typeof usersApi.update>[1] }) => usersApi.update(id, body),
    onSuccess: () => {
      toast.success("User updated");
      qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (!isAdmin) return <p className="p-6 text-sm text-slate-600">Admins only.</p>;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 p-6">
      <h1 className="text-xl font-semibold">Users</h1>
      <Card title="Add user">
        <form onSubmit={submit} className="grid gap-3 p-4 sm:grid-cols-5">
          {create.isError && (
            <div className="sm:col-span-5">
              <Alert kind="error">{errorMessage(create.error)}</Alert>
            </div>
          )}
          <Field label="Email">
            <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Name">
            <Input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
          </Field>
          <Field label="Role">
            <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} className="w-full">
              <option value="viewer">Viewer (view only)</option>
              <option value="admin">Admin (full access)</option>
            </Select>
          </Field>
          <Field label="Initial password" hint="At least 8 characters">
            <PasswordInput required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
          </Field>
          <div className="flex items-end">
            <Button type="submit" loading={create.isPending} className="w-full">
              Add user
            </Button>
          </div>
        </form>
      </Card>

      <Card>
        {users.isLoading && <Spinner className="py-8" />}
        <Table>
          <thead>
            <tr>
              <Th>User</Th>
              <Th>Role</Th>
              <Th>Status</Th>
              <Th>Last sign in</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody>
            {users.data?.map((u) => (
              <tr key={u.id}>
                <Td>
                  <div className="font-medium">{u.full_name || "-"}</div>
                  <div className="text-xs text-slate-500">{u.email}</div>
                </Td>
                <Td>
                  <Select
                    value={u.role}
                    disabled={u.id === me?.id}
                    onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value as Role } })}
                    className="h-8 text-xs"
                  >
                    <option value="viewer">viewer</option>
                    <option value="admin">admin</option>
                  </Select>
                </Td>
                <Td>{u.is_active ? <Badge color="#22C55E">active</Badge> : <Badge color="#9CA3AF">disabled</Badge>}</Td>
                <Td className="text-xs text-slate-500">{fmtDateTime(u.last_login_at)}</Td>
                <Td className="space-x-2">
                  {u.id !== me?.id && (
                    <Button size="sm" variant="outline" onClick={() => update.mutate({ id: u.id, body: { is_active: !u.is_active } })}>
                      {u.is_active ? "Disable" : "Enable"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const pw = window.prompt(`New password for ${u.email} (min 8 characters)`);
                      if (pw) update.mutate({ id: u.id, body: { password: pw } });
                    }}
                  >
                    Reset password
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </main>
  );
}

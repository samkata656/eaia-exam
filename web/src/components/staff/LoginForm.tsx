"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert, TextField } from "@/components/ui/Field";
import { PasswordField } from "@/components/ui/PasswordField";
import { authClient } from "@/lib/auth-client";

export function LoginForm({ next, notStaff }: { next: string; notStaff: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    const { error } = await authClient.signIn.email({ email, password });
    setBusy(false);
    if (error) {
      setError(
        error.status === 429
          ? "Too many attempts. Wait a minute and try again."
          : "That email and password don't match a staff account. Check for typos, or ask a manager to reset your access.",
      );
      return;
    }
    router.replace(next);
    router.refresh();
  }

  async function signOut() {
    await authClient.signOut();
    router.refresh();
  }

  if (notStaff) {
    return (
      <div className="space-y-4">
        <Alert tone="info">
          You&apos;re signed in, but this account isn&apos;t approved for the support dashboard yet. Ask a manager to approve it.
        </Alert>
        <button type="button" onClick={signOut} className="min-h-11 rounded-lg border border-ch-700 px-4 text-sm hover:border-ch-500">
          Sign out
        </button>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={onSubmit} className="space-y-5">
      <TextField label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
      <PasswordField label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      {error && <Alert tone="error">{error}</Alert>}
      <button
        type="submit"
        disabled={busy}
        className="inline-flex min-h-12 w-full items-center justify-center rounded-lg bg-signal px-6 text-[15px] font-semibold text-core hover:bg-[#ff7d4d] active:scale-[0.98] disabled:opacity-70"
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

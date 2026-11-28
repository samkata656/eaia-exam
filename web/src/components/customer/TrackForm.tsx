"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { Alert, TextField } from "@/components/ui/Field";
import { errorText, t, type Lang } from "@/lib/i18n";
import { trackInputSchema } from "@/lib/validation";
import { Turnstile } from "./Turnstile";

type Result = { ticketNo: string; status: string; createdAt: string; reply: string | null };

export function TrackForm({ lang, initialTicket, turnstileSiteKey }: { lang: Lang; initialTicket: string; turnstileSiteKey: string }) {
  const d = t(lang);
  const [ticketNo, setTicketNo] = useState(initialTicket);
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const onToken = useCallback((tk: string | null) => setToken(tk), []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const r = trackInputSchema.safeParse({ ticketNo, email });
    if (!r.success) {
      const errs: Record<string, string> = {};
      for (const i of r.error.issues) errs[String(i.path[0])] ??= i.message;
      setErrors(errs);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const res = await fetch("/api/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticketNo, email, turnstileToken: token }),
      });
      const data = await res.json();
      if (res.ok && data.ok) setResult(data);
      else {
        setResult(null);
        setFormError(data.code ?? "processing_failed");
      }
    } catch {
      setFormError("network");
    } finally {
      setBusy(false);
      setResetKey((k) => k + 1);
    }
  }

  return (
    <div className="space-y-6">
      <form noValidate onSubmit={onSubmit} className="space-y-5 rounded-[18px] border border-ch-700 p-5 sm:p-8">
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField
            label={d.ticketNo}
            value={ticketNo}
            onChange={(e) => setTicketNo(e.target.value)}
            placeholder="TCK-001001"
            autoCapitalize="characters"
            spellCheck={false}
            hint={d.ticketHint}
            error={errors.ticketNo ? errorText(lang, errors.ticketNo) : undefined}
          />
          <TextField
            label={d.email}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errors.email ? errorText(lang, errors.email) : undefined}
          />
        </div>
        <Turnstile siteKey={turnstileSiteKey} onToken={onToken} resetKey={resetKey} />
        {formError && <Alert tone="error">{errorText(lang, formError)}</Alert>}
        {turnstileSiteKey && (
          <p className="text-xs text-ch-300">
            {d.turnstileNote}{" "}
            <Link href="/privacy" className="text-signal-blue hover:underline">
              {d.turnstileNoteLink}
            </Link>
            .
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-12 items-center justify-center rounded-lg bg-signal px-6 text-[15px] font-semibold text-core hover:bg-[#ff7d4d] active:scale-[0.98] disabled:opacity-70"
        >
          {d.trackSubmit}
        </button>
      </form>

      {result && (
        <section className="space-y-4 rounded-[18px] border border-ch-700 bg-ch-900 p-5 sm:p-8" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="font-mono text-xl">{result.ticketNo}</p>
            <span className="rounded-full border border-ch-500 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.12em]">
              {d.status[result.status] ?? result.status}
            </span>
          </div>
          <p className="text-xs text-ch-300">
            {d.trackFiled} {new Date(result.createdAt).toLocaleString(lang === "bg" ? "bg-BG" : "en-GB")}
          </p>
          <div>
            <h2 className="mb-2 text-sm font-semibold">{d.trackReply}</h2>
            {result.reply ? (
              <p className="whitespace-pre-line text-[15px] leading-relaxed">{result.reply}</p>
            ) : (
              <p className="text-[15px] text-ch-300">{d.trackNoReply}</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

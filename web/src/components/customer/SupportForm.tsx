"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PerimeterPipeline, type PipelineState } from "@/components/pipeline/PerimeterPipeline";
import { Alert, TextArea, TextField } from "@/components/ui/Field";
import { errorText, t, type Lang } from "@/lib/i18n";
import { MAX_PHOTO_BYTES, PHOTO_TYPES, fieldErrors, ticketInputSchema } from "@/lib/validation";
import { Turnstile } from "./Turnstile";

type Values = { name: string; email: string; orderNo: string; message: string };
const EMPTY: Values = { name: "", email: "", orderNo: "", message: "" };

/** Stage schedule while waiting for the real response (ms from submit). The last stage waits for the server. */
const STAGE_AT = [0, 900, 2400, 4200, 6500, 10500];

export function SupportForm({ lang, turnstileSiteKey }: { lang: Lang; turnstileSiteKey: string }) {
  const d = t(lang);
  const [values, setValues] = useState<Values>(EMPTY);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ name: string; path: string | null; uploading: boolean; error?: string } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [pipe, setPipe] = useState<{ state: PipelineState; stage: number; errorStage?: number }>({ state: "idle", stage: 0 });
  const [result, setResult] = useState<{ ticketNo: string; eta: "standard" | "urgent" } | null>(null);
  const timers = useRef<number[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const onToken = useCallback((tk: string | null) => setToken(tk), []);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const validate = (v: Values) => {
    const r = ticketInputSchema.safeParse({ ...v, lang });
    return r.success ? {} : fieldErrors(r.error);
  };

  // blur-first validation; once a field shows an error, re-check it on every keystroke so it clears instantly
  const onChange = (k: keyof Values) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const next = { ...values, [k]: e.target.value };
    setValues(next);
    if (touched[k] && errors[k]) setErrors((p) => ({ ...p, [k]: validate(next)[k] ?? "" }));
  };
  const onBlur = (k: keyof Values) => () => {
    setTouched((p) => ({ ...p, [k]: true }));
    if (values[k]) setErrors((p) => ({ ...p, [k]: validate(values)[k] ?? "" }));
  };

  async function onPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) {
      setPhoto({ name: file.name, path: null, uploading: false, error: "photo_type" });
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setPhoto({ name: file.name, path: null, uploading: false, error: "photo_too_big" });
      return;
    }
    setPhoto({ name: file.name, path: null, uploading: true });
    try {
      const fd = new FormData();
      fd.append("photo", file);
      const res = await fetch("/api/uploads", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data.ok) setPhoto({ name: file.name, path: null, uploading: false, error: data.code ?? "photo_invalid" });
      else setPhoto({ name: file.name, path: data.photoPath, uploading: false });
    } catch {
      setPhoto({ name: file.name, path: null, uploading: false, error: "network" });
    }
  }

  function clearPhoto() {
    setPhoto(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const errs = validate(values);
    setTouched({ name: true, email: true, orderNo: true, message: true });
    setErrors(errs);
    if (Object.values(errs).some(Boolean)) {
      setFormError("validation");
      return;
    }
    if (photo?.uploading) return;

    // start the pipeline animation
    timers.current.forEach(clearTimeout);
    setPipe({ state: "running", stage: 0 });
    timers.current = STAGE_AT.map((ms, i) => window.setTimeout(() => setPipe((p) => (p.state === "running" ? { ...p, stage: i } : p)), ms));

    try {
      const res = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, photoPath: photo?.path ?? null, lang, turnstileToken: token }),
      });
      const data = await res.json().catch(() => ({ ok: false, code: "processing_failed" }));
      timers.current.forEach(clearTimeout);
      if (res.ok && data.ok) {
        setPipe({ state: "success", stage: 6 });
        window.setTimeout(() => setResult({ ticketNo: data.ticketNo, eta: data.eta }), 900);
        return;
      }
      if (data.fields) setErrors(data.fields);
      setFormError(data.code ?? "processing_failed");
      setPipe({ state: "error", stage: 0, errorStage: data.code === "order_mismatch" ? 0 : 5 });
      if (data.code === "order_mismatch") setErrors((p) => ({ ...p, orderNo: "order_mismatch" }));
    } catch {
      timers.current.forEach(clearTimeout);
      setFormError("network");
      setPipe({ state: "error", stage: 0, errorStage: 0 });
    } finally {
      setResetKey((k) => k + 1);
    }
  }

  const busy = pipe.state === "running";
  const err = (k: string) => (touched[k] && errors[k] ? errorText(lang, errors[k]) : undefined);

  if (result) {
    return (
      <PerimeterPipeline labels={d.stages} stage={6} state="success">
        <div className="space-y-6 p-6 sm:p-10" role="status" aria-live="polite">
          <p className="eyebrow text-ok">{d.successTitle}</p>
          <div>
            <p className="text-sm text-ch-300">{d.successTicket}</p>
            <p className="mt-1 font-mono text-3xl font-medium tracking-wide sm:text-4xl">{result.ticketNo}</p>
          </div>
          <p className="text-[15px]">{result.eta === "urgent" ? d.successEtaUrgent : d.successEtaStandard}</p>
          <p className="text-sm text-ch-300">{d.successKeep}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setValues(EMPTY);
                setTouched({});
                setErrors({});
                clearPhoto();
                setPipe({ state: "idle", stage: 0 });
              }}
              className="min-h-11 rounded-lg border border-ch-700 px-5 text-sm font-normal hover:border-ch-500"
            >
              {d.successAnother}
            </button>
            <Link
              href={`/track?ticket=${encodeURIComponent(result.ticketNo)}`}
              className="inline-flex min-h-11 items-center justify-center rounded-lg px-5 text-sm font-normal text-signal-blue hover:underline"
            >
              {d.successTrack} →
            </Link>
          </div>
        </div>
      </PerimeterPipeline>
    );
  }

  return (
    <PerimeterPipeline labels={d.stages} stage={pipe.stage} state={pipe.state} errorStage={pipe.errorStage}>
      <form noValidate onSubmit={onSubmit} className="space-y-5 p-5 sm:p-8" aria-busy={busy}>
        <div className="grid gap-5 sm:grid-cols-2">
          <TextField label={d.name} name="name" autoComplete="name" value={values.name} onChange={onChange("name")} onBlur={onBlur("name")} error={err("name")} disabled={busy} />
          <TextField
            label={d.email}
            name="email"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={values.email}
            onChange={onChange("email")}
            onBlur={onBlur("email")}
            hint={d.emailHint}
            error={err("email")}
            disabled={busy}
          />
        </div>
        <TextField
          label={d.orderNo}
          name="orderNo"
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="HT-10421"
          value={values.orderNo}
          onChange={onChange("orderNo")}
          onBlur={onBlur("orderNo")}
          hint={d.orderHint}
          error={err("orderNo")}
          disabled={busy}
          className="sm:max-w-xs"
        />
        <TextArea label={d.message} name="message" value={values.message} onChange={onChange("message")} onBlur={onBlur("message")} hint={d.messageHint} error={err("message")} disabled={busy} maxLength={4000} />

        <div>
          <span className="mb-1.5 block text-sm font-medium">{d.photo}</span>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-dashed border-ch-500 px-4 text-sm font-normal text-ch-300 hover:border-paper hover:text-paper has-[:disabled]:cursor-not-allowed">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 7h3l2-2h6l2 2h3v12H4z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <circle cx="12" cy="13" r="3.5" stroke="currentColor" strokeWidth="2" />
              </svg>
              {photo?.uploading ? d.photoUploading : d.photoChoose}
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={onPhoto} className="sr-only" disabled={busy || photo?.uploading} />
            </label>
            {photo && (
              <span className="flex min-w-0 items-center gap-2 font-mono text-xs text-ch-300">
                <span className="max-w-[14rem] truncate">{photo.name}</span>
                {photo.path && <span className="text-ok">✓</span>}
                <button type="button" onClick={clearPhoto} className="min-h-9 px-2 text-ch-300 underline-offset-2 hover:text-paper hover:underline" disabled={busy}>
                  {d.photoRemove}
                </button>
              </span>
            )}
          </div>
          <p className={`mt-1.5 text-xs ${photo?.error ? "text-err" : "text-ch-300"}`} aria-live="polite">
            {photo?.error ? errorText(lang, photo.error) : d.photoHint}
          </p>
        </div>

        <Turnstile siteKey={turnstileSiteKey} onToken={onToken} resetKey={resetKey} />

        {formError && formError !== "validation" && <Alert tone="error">{errorText(lang, formError)}</Alert>}

        {turnstileSiteKey && (
          <p className="text-xs text-ch-300">
            {d.turnstileNote}{" "}
            <Link href="/privacy" className="text-signal-blue hover:underline">
              {d.turnstileNoteLink}
            </Link>
            .
          </p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="submit"
            disabled={busy || !!photo?.uploading}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-signal px-6 text-[15px] font-semibold text-core transition-[transform,background-color] duration-150 hover:bg-[#ff7d4d] active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
          >
            {busy ? d.submitting : d.submit}
          </button>
          {busy && (
            <p className="font-mono text-xs text-ch-300 xl:hidden" aria-live="polite">
              {d.stageNow} <span className="text-signal">{d.stages[pipe.stage]}</span>
            </p>
          )}
        </div>
      </form>
    </PerimeterPipeline>
  );
}

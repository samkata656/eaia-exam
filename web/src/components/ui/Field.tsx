import { useId } from "react";

type Common = {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
};

const inputCls = (err?: string) =>
  `w-full rounded-lg border bg-ch-900 px-3.5 py-3 text-[15px] font-normal text-paper placeholder:text-ch-500 transition-colors focus:outline-none focus-visible:border-signal-blue ${
    err ? "border-err" : "border-ch-700 hover:border-ch-500"
  }`;

export function TextField({
  label,
  hint,
  error,
  className = "",
  ...props
}: Common & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={!!error}
        aria-describedby={`${id}-help`}
        className={inputCls(error)}
        {...props}
      />
      <p id={`${id}-help`} className={`mt-1.5 text-xs ${error ? "text-err" : "text-ch-300"}`} aria-live="polite">
        {error || hint}
      </p>
    </div>
  );
}

export function TextArea({
  label,
  hint,
  error,
  className = "",
  ...props
}: Common & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      <textarea
        id={id}
        aria-invalid={!!error}
        aria-describedby={`${id}-help`}
        className={`${inputCls(error)} min-h-36 resize-y leading-relaxed`}
        {...props}
      />
      <p id={`${id}-help`} className={`mt-1.5 text-xs ${error ? "text-err" : "text-ch-300"}`} aria-live="polite">
        {error || hint}
      </p>
    </div>
  );
}

export function Alert({ tone, children }: { tone: "error" | "info" | "ok"; children: React.ReactNode }) {
  const c =
    tone === "error"
      ? "border-err/50 bg-err/10 text-paper"
      : tone === "ok"
        ? "border-ok/50 bg-ok/10 text-paper"
        : "border-signal-blue/40 bg-signal-blue/10 text-paper";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-4 py-3 text-sm font-normal ${c}`}>
      {children}
    </div>
  );
}

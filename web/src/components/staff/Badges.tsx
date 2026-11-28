const STATUS_TONE: Record<string, string> = {
  New: "border-signal-blue/50 text-signal-blue",
  "Auto-answered": "border-ok/50 text-ok",
  "Waiting for approval": "border-warn/60 text-warn",
  "Approved & sent": "border-ok/50 text-ok",
  Rejected: "border-ch-500 text-ch-300",
  "Manual review": "border-warn/60 text-warn",
  Closed: "border-ch-700 text-ch-500",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] ${STATUS_TONE[status] ?? "border-ch-500 text-ch-300"}`}>
      {status}
    </span>
  );
}

export function UrgencyBadge({ urgency }: { urgency: string }) {
  const cls =
    urgency === "High" ? "bg-signal text-core" : urgency === "Medium" ? "border border-ch-500 text-paper" : "border border-ch-700 text-ch-300";
  return <span className={`inline-flex rounded px-2 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.1em] ${cls}`}>{urgency}</span>;
}

export function RuleBadge({ rule }: { rule: string | null }) {
  if (!rule) return null;
  const danger = rule === "INJ" || rule === "AI_ERROR";
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 font-mono text-[10.5px] ${danger ? "border-err/60 text-err" : "border-ch-700 text-ch-300"}`}>
      {rule}
    </span>
  );
}

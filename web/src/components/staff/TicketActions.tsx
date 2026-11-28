"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Alert } from "@/components/ui/Field";

const STATUSES = ["New", "Auto-answered", "Waiting for approval", "Approved & sent", "Rejected", "Manual review", "Closed"];

const ERR: Record<string, string> = {
  email_failed: "Gmail couldn't send the email. The error is in error_log – check the Gmail credential in n8n, then try again.",
  n8n_unavailable: "The automation service (n8n) isn't reachable right now. Try again in a minute.",
  n8n_timeout: "n8n took too long to answer. Check the ticket status before sending again, so the customer doesn't get two emails.",
  reply_invalid: "The reply must be between 5 and 5000 characters.",
  closed: "This ticket is closed. Reopen it (change the status) before sending.",
  not_found: "This ticket no longer exists.",
  unauthorized: "Your session expired. Sign in again.",
};

export function TicketActions({ ticketNo, status, draft, finalReply, repliedAt }: { ticketNo: string; status: string; draft: string; finalReply: string | null; repliedAt: string | null }) {
  const router = useRouter();
  const [reply, setReply] = useState(finalReply ?? draft);
  const [newStatus, setNewStatus] = useState(status);
  const [busy, setBusy] = useState<"send" | "status" | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function send() {
    setBusy("send");
    setMsg(null);
    const res = await fetch(`/api/staff/tickets/${ticketNo}/send`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply }) });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (res.ok && data.ok) {
      setMsg({ tone: "ok", text: "Reply sent to the customer. Status: Approved & sent." });
      router.refresh();
    } else setMsg({ tone: "error", text: ERR[data.code] ?? "Sending failed. Nothing was sent – try again." });
  }

  async function saveStatus() {
    setBusy("status");
    setMsg(null);
    const res = await fetch(`/api/staff/tickets/${ticketNo}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: newStatus }) });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (res.ok && data.ok) {
      setMsg({ tone: "ok", text: `Status changed to ${newStatus}.` });
      router.refresh();
    } else setMsg({ tone: "error", text: ERR[data.code] ?? "Couldn't change the status. Try again." });
  }

  return (
    <section className="space-y-4 rounded-[14px] border border-ch-800 bg-ch-900 p-4 sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{repliedAt ? "Final reply (sent)" : "AI draft → reply"}</h2>
        {repliedAt && <span className="font-mono text-[11px] text-ok">sent {new Date(repliedAt).toLocaleString("en-GB")}</span>}
      </div>
      {draft && finalReply && finalReply !== draft && (
        <details className="text-sm text-ch-300">
          <summary className="cursor-pointer">Show original AI draft</summary>
          <p className="mt-2 whitespace-pre-line rounded-lg border border-ch-800 p-3">{draft}</p>
        </details>
      )}
      <label className="block">
        <span className="sr-only">Reply to customer</span>
        <textarea
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          rows={10}
          placeholder="No AI draft for this ticket – write the reply here."
          className="w-full resize-y rounded-lg border border-ch-700 bg-core px-3.5 py-3 text-[15px] font-normal leading-relaxed hover:border-ch-500 focus:outline-none focus-visible:border-signal-blue"
        />
      </label>
      {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={send}
          disabled={!!busy || reply.trim().length < 5 || status === "Closed"}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-signal px-5 text-sm font-semibold text-core hover:bg-[#ff7d4d] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy === "send" ? "Sending…" : repliedAt ? "Send again" : "Send reply to customer"}
        </button>
        <div className="flex items-center gap-2">
          <label className="sr-only" htmlFor="status">Status</label>
          <select id="status" value={newStatus} onChange={(e) => setNewStatus(e.target.value)} className="min-h-11 rounded-lg border border-ch-700 bg-core px-3 text-sm">
            {STATUSES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={saveStatus}
            disabled={!!busy || newStatus === status}
            className="min-h-11 rounded-lg border border-ch-700 px-4 text-sm hover:border-ch-500 disabled:opacity-50"
          >
            {busy === "status" ? "Saving…" : "Change status"}
          </button>
        </div>
      </div>
    </section>
  );
}

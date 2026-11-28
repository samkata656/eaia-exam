"use client";

import { useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "assistant" | "error"; text: string };

const EXAMPLES = ["Колко искания за връщане на пари имахме тази седмица?", "Покажи всички High запитвания, които още са отворени", "Which department had the most tickets today?"];

const ERR: Record<string, string> = {
  rate_limited: "Too many questions in a short time. Wait a few minutes.",
  n8n_unavailable: "The assistant (n8n) isn't reachable right now. Try again in a minute.",
  n8n_timeout: "The assistant took too long. Try a narrower question.",
  assistant_failed: "The assistant couldn't answer – the error was logged. Try rephrasing.",
};

export function AssistantChat() {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  // Block body on purpose: scrollIntoView() returns a Promise in current browsers, and an effect may only return a cleanup function.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, busy]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setMsgs((m) => [...m, { role: "user", text: q }]);
    setInput("");
    setBusy(true);
    try {
      const res = await fetch("/api/staff/assistant", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: q }) });
      const data = await res.json();
      setMsgs((m) => [...m, data.ok ? { role: "assistant", text: data.answer } : { role: "error", text: ERR[data.code] ?? "Something went wrong. Try again." }]);
    } catch {
      setMsgs((m) => [...m, { role: "error", text: "Can't reach the server. Check your connection." }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[60dvh] flex-col rounded-[18px] border border-ch-800 bg-ch-900">
      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5" aria-live="polite">
        {msgs.length === 0 && (
          <div className="space-y-2">
            <p className="text-sm text-ch-300">Try:</p>
            {EXAMPLES.map((e) => (
              <button key={e} type="button" onClick={() => ask(e)} className="block min-h-10 rounded-lg border border-ch-700 px-3 py-2 text-left text-sm hover:border-ch-500">
                {e}
              </button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex"}>
            <p
              className={`max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${
                m.role === "user" ? "bg-ch-700" : m.role === "error" ? "border border-err/50 bg-err/10" : "border border-ch-700"
              }`}
            >
              {m.text}
            </p>
          </div>
        ))}
        {busy && <p className="font-mono text-xs text-ch-300">querying tickets…</p>}
        <div ref={endRef} />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(input);
        }}
        className="flex gap-2 border-t border-ch-800 p-3"
      >
        <label htmlFor="ask" className="sr-only">Ask the assistant</label>
        <input
          id="ask"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about tickets…"
          maxLength={2000}
          className="min-h-11 flex-1 rounded-lg border border-ch-700 bg-core px-3.5 text-[15px] hover:border-ch-500 focus:outline-none focus-visible:border-signal-blue"
        />
        <button type="submit" disabled={busy || !input.trim()} className="min-h-11 rounded-lg bg-signal px-5 text-sm font-semibold text-core disabled:opacity-50">
          Ask
        </button>
      </form>
    </div>
  );
}

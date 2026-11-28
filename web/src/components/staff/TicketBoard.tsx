"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LivePipeline, laneFor, type LaneKey, type LivePipelineHandle } from "@/components/pipeline/LivePipeline";
import type { Filters, Stats, TicketListItem } from "@/lib/tickets";
import { RuleBadge, StatusBadge, UrgencyBadge } from "./Badges";

const STATUSES = ["New", "Auto-answered", "Waiting for approval", "Approved & sent", "Rejected", "Manual review", "Closed"];
const DEPTS = ["Technical support", "Returns & refunds", "Shipping & delivery", "Billing & invoices", "Other"];
const URG = ["High", "Medium", "Low"];
const OPEN = new Set(["New", "Waiting for approval", "Manual review"]);

type TicketEvent = { op: "INSERT" | "UPDATE"; ticketNo: string; status: string };

export function TicketBoard({ initialTickets, initialStats, initialFilters }: { initialTickets: TicketListItem[]; initialStats: Stats; initialFilters: Filters }) {
  const router = useRouter();
  const [tickets, setTickets] = useState(initialTickets);
  const [stats, setStats] = useState(initialStats);
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [live, setLive] = useState<"connecting" | "live" | "offline">("connecting");
  const [flash, setFlash] = useState<Record<string, number>>({});
  const pipe = useRef<LivePipelineHandle>(null);
  const filtersRef = useRef(filters);
  useEffect(() => {
    filtersRef.current = filters;
  }, [filters]);

  const refresh = useCallback(async (f: Filters = filtersRef.current) => {
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();
    const res = await fetch(`/api/staff/tickets${qs ? `?${qs}` : ""}`, { cache: "no-store" });
    if (res.status === 401) {
      router.replace("/login");
      return;
    }
    const data = await res.json();
    if (data.ok) {
      setTickets(data.tickets);
      setStats(data.stats);
    }
  }, [router]);

  // live updates over SSE (auto-reconnects)
  useEffect(() => {
    let timer: number | undefined;
    const es = new EventSource("/api/stream");
    es.addEventListener("ready", () => setLive("live"));
    es.addEventListener("ticket", (ev) => {
      const e = JSON.parse((ev as MessageEvent).data) as TicketEvent;
      pipe.current?.fire(laneFor(e.status), e.op === "INSERT");
      setFlash((p) => ({ ...p, [e.ticketNo]: Date.now() }));
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), 250);
    });
    es.onerror = () => setLive(es.readyState === EventSource.CLOSED ? "offline" : "connecting");
    return () => {
      window.clearTimeout(timer);
      es.close();
    };
  }, [refresh]);

  const setFilter = (k: keyof Filters, v: string) => {
    const next = { ...filters, [k]: v || undefined };
    setFilters(next);
    const qs = new URLSearchParams(Object.entries(next).filter(([, x]) => x) as [string, string][]).toString();
    router.replace(`/dashboard${qs ? `?${qs}` : ""}`, { scroll: false });
    void refresh(next);
  };

  const laneCounts = useMemo(() => {
    const c: Record<LaneKey, number> = { answered: 0, waiting: 0, manual: 0, rejected: 0 };
    for (const t of tickets) c[laneFor(t.status)]++;
    return c;
  }, [tickets]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Support queue</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Tickets</h1>
        </div>
        <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em] text-ch-300" aria-live="polite">
          <span className={`h-2 w-2 rounded-full ${live === "live" ? "bg-ok" : live === "connecting" ? "bg-warn" : "bg-err"}`} />
          {live === "live" ? "Live" : live === "connecting" ? "Connecting" : "Offline – refresh"}
        </span>
      </div>

      {/* stats */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_2fr_1.3fr]" aria-label="Open tickets">
        <div className="rounded-[14px] border border-ch-800 bg-ch-900 p-4">
          <p className="eyebrow">Open now</p>
          <p className="mt-1 font-mono text-4xl">{stats.open}</p>
          <p className="mt-1 text-xs text-ch-300">{stats.today} new today</p>
        </div>
        <div className="rounded-[14px] border border-ch-800 bg-ch-900 p-4">
          <p className="eyebrow">Open by department</p>
          <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
            {DEPTS.map((d) => (
              <li key={d} className="flex justify-between gap-2">
                <button type="button" onClick={() => setFilter("department", filters.department === d ? "" : d)} className="truncate text-left text-ch-300 hover:text-paper">
                  {d}
                </button>
                <span className="font-mono">{stats.byDepartment[d] ?? 0}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="rounded-[14px] border border-ch-800 bg-ch-900 p-4">
          <p className="eyebrow">Open by urgency</p>
          <ul className="mt-2 space-y-1.5">
            {URG.map((u) => {
              const n = stats.byUrgency[u] ?? 0;
              const pct = stats.open ? (n / stats.open) * 100 : 0;
              return (
                <li key={u} className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-2 text-sm">
                  <button type="button" onClick={() => setFilter("urgency", filters.urgency === u ? "" : u)} className="text-left">
                    <UrgencyBadge urgency={u} />
                  </button>
                  <span className="h-1.5 overflow-hidden rounded-full bg-ch-800">
                    <span className={`block h-full rounded-full ${u === "High" ? "bg-signal" : "bg-ch-500"}`} style={{ width: `${pct}%` }} />
                  </span>
                  <span className="text-right font-mono">{n}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <LivePipeline ref={pipe} counts={laneCounts} />

      {/* filters */}
      <section className="flex flex-wrap items-end gap-3" aria-label="Filters">
        <Select label="Status" value={filters.status ?? ""} onChange={(v) => setFilter("status", v)} options={[["", "All"], ["open", "Open (needs a human)"], ...STATUSES.map((s) => [s, s] as [string, string])]} />
        <Select label="Department" value={filters.department ?? ""} onChange={(v) => setFilter("department", v)} options={[["", "All"], ...DEPTS.map((s) => [s, s] as [string, string])]} />
        <Select label="Urgency" value={filters.urgency ?? ""} onChange={(v) => setFilter("urgency", v)} options={[["", "All"], ...URG.map((s) => [s, s] as [string, string])]} />
        {(filters.status || filters.department || filters.urgency) && (
          <button type="button" onClick={() => { setFilters({}); router.replace("/dashboard", { scroll: false }); void refresh({}); }} className="min-h-10 px-2 text-sm text-signal-blue hover:underline">
            Clear filters
          </button>
        )}
      </section>

      {/* list */}
      {tickets.length === 0 ? (
        <div className="rounded-[14px] border border-dashed border-ch-700 p-10 text-center">
          <p className="font-medium">No tickets match these filters.</p>
          <p className="mt-1 text-sm text-ch-300">New requests appear here instantly – submit one from the customer form to see the pipeline run.</p>
          <Link href="/" target="_blank" className="mt-4 inline-flex min-h-10 items-center rounded-lg border border-ch-700 px-4 text-sm hover:border-ch-500">
            Open customer form ↗
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-ch-800 overflow-hidden rounded-[14px] border border-ch-800">
          {tickets.map((t) => {
            const hot = t.urgency === "High" && OPEN.has(t.status);
            return (
              <li key={t.ticketNo} className={flash[t.ticketNo] ? "ht-row-flash" : undefined} data-flash={flash[t.ticketNo]}>
                <Link
                  href={`/dashboard/tickets/${t.ticketNo}`}
                  className={`grid gap-x-4 gap-y-1.5 px-4 py-3.5 transition-colors hover:bg-ch-900 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto] sm:items-center ${hot ? "border-l-2 border-l-signal bg-signal/[0.04]" : "border-l-2 border-l-transparent"}`}
                >
                  <div className="flex items-center gap-2 sm:block">
                    <p className="font-mono text-sm">{t.ticketNo}</p>
                    <p className="font-mono text-[11px] text-ch-500">{new Date(t.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {t.customerName} <span className="font-mono text-xs font-normal text-ch-500">· {t.orderNo}</span>
                    </p>
                    <p className="truncate text-sm text-ch-300">{t.aiSummary ?? "—"}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                    <span className="text-xs text-ch-300">{t.department ?? "—"}</span>
                    <RuleBadge rule={t.policyRule} />
                    <UrgencyBadge urgency={t.urgency} />
                    <StatusBadge status={t.status} />
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="block text-xs">
      <span className="mb-1 block text-ch-300">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 rounded-lg border border-ch-700 bg-ch-900 px-3 pr-8 text-sm text-paper hover:border-ch-500"
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

import "server-only";
import { EventEmitter } from "node:events";
import postgres from "postgres";

/**
 * Live updates (replaces Supabase Realtime).
 * One dedicated Postgres connection per app process LISTENs on the `tickets` channel
 * (fed by the tickets_notify trigger) and fans events out to SSE subscribers in memory.
 */
export type TicketEvent = {
  op: "INSERT" | "UPDATE";
  id: string;
  ticketNo: string;
  status: string;
  urgency: string;
  department: string | null;
};

type G = { __htBus?: EventEmitter; __htListen?: Promise<void> };
const g = globalThis as unknown as G;

const bus = (g.__htBus ??= (() => {
  const e = new EventEmitter();
  e.setMaxListeners(500);
  return e;
})());

function ensureListening() {
  if (g.__htListen) return g.__htListen;
  const url = process.env.DATABASE_URL;
  if (!url) return Promise.resolve();
  const listener = postgres(url, { max: 1, onnotice: () => {} });
  g.__htListen = listener
    .listen("tickets", (payload) => {
      try {
        bus.emit("ticket", JSON.parse(payload) as TicketEvent);
      } catch {
        /* ignore malformed payloads */
      }
    })
    .then(() => undefined)
    .catch((err) => {
      console.error("[realtime] LISTEN failed", err);
      g.__htListen = undefined;
    });
  return g.__htListen;
}

export function subscribe(fn: (e: TicketEvent) => void): () => void {
  void ensureListening();
  bus.on("ticket", fn);
  return () => bus.off("ticket", fn);
}

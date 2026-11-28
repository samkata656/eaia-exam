import "server-only";
import { and, desc, eq, inArray, sql as dsql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { DEPARTMENTS, TICKET_STATUSES, URGENCIES, type Department, type TicketStatus, type Urgency } from "@/db/schema";

/** "Open" = still needs a human: not yet answered, approved, rejected or closed. */
export const OPEN_STATUSES: TicketStatus[] = ["New", "Waiting for approval", "Manual review"];

export type TicketListItem = {
  ticketNo: string;
  createdAt: string;
  customerName: string;
  orderNo: string;
  department: Department | null;
  urgency: Urgency;
  status: TicketStatus;
  policyRule: string | null;
  aiSummary: string | null;
  sentiment: string | null;
  sentimentStrength: number | null;
};

export type Filters = { status?: string; department?: string; urgency?: string };

export function parseFilters(sp: Record<string, string | string[] | undefined>): Filters {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
  const f: Filters = {};
  const status = one(sp.status);
  const department = one(sp.department);
  const urgency = one(sp.urgency);
  if (status === "open" || (status && (TICKET_STATUSES as readonly string[]).includes(status))) f.status = status;
  if (department && (DEPARTMENTS as readonly string[]).includes(department)) f.department = department;
  if (urgency && (URGENCIES as readonly string[]).includes(urgency)) f.urgency = urgency;
  return f;
}

export async function listTickets(f: Filters, limit = 200): Promise<TicketListItem[]> {
  const t = schema.tickets;
  const where: SQL[] = [];
  if (f.status === "open") where.push(inArray(t.status, OPEN_STATUSES));
  else if (f.status) where.push(eq(t.status, f.status as TicketStatus));
  if (f.department) where.push(eq(t.department, f.department as Department));
  if (f.urgency) where.push(eq(t.urgency, f.urgency as Urgency));
  const rows = await db
    .select({
      ticketNo: t.ticketNo,
      createdAt: t.createdAt,
      customerName: t.customerName,
      orderNo: t.orderNo,
      department: t.department,
      urgency: t.urgency,
      status: t.status,
      policyRule: t.policyRule,
      aiSummary: t.aiSummary,
      sentiment: t.sentiment,
      sentimentStrength: t.sentimentStrength,
    })
    .from(t)
    .where(where.length ? and(...where) : undefined)
    // High urgency first among open tickets, then newest
    .orderBy(dsql`case when ${t.urgency} = 'High' and ${t.status} in ('New','Waiting for approval','Manual review') then 0 else 1 end`, desc(t.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }));
}

export type Stats = {
  open: number;
  byDepartment: Record<string, number>;
  byUrgency: Record<string, number>;
  today: number;
};

export async function ticketStats(): Promise<Stats> {
  const t = schema.tickets;
  const rows = await db
    .select({ department: t.department, urgency: t.urgency, n: dsql<number>`count(*)::int` })
    .from(t)
    .where(inArray(t.status, OPEN_STATUSES))
    .groupBy(t.department, t.urgency);
  const [{ today }] = await db
    .select({ today: dsql<number>`count(*)::int` })
    .from(t)
    .where(dsql`${t.createdAt} >= date_trunc('day', now() at time zone 'Europe/Sofia') at time zone 'Europe/Sofia'`);
  const byDepartment: Record<string, number> = Object.fromEntries(DEPARTMENTS.map((d) => [d, 0]));
  const byUrgency: Record<string, number> = Object.fromEntries(URGENCIES.map((u) => [u, 0]));
  let open = 0;
  for (const r of rows) {
    byDepartment[r.department ?? "Other"] = (byDepartment[r.department ?? "Other"] ?? 0) + r.n;
    byUrgency[r.urgency] += r.n;
    open += r.n;
  }
  return { open, byDepartment, byUrgency, today };
}

export async function getTicket(ticketNo: string) {
  const [row] = await db.select().from(schema.tickets).where(eq(schema.tickets.ticketNo, ticketNo)).limit(1);
  if (!row) return null;
  const [order] = await db.select().from(schema.orders).where(eq(schema.orders.orderNo, row.orderNo)).limit(1);
  const security = await db
    .select()
    .from(schema.securityLog)
    .where(eq(schema.securityLog.ticketNo, ticketNo))
    .orderBy(desc(schema.securityLog.createdAt))
    .limit(5);
  const daysSincePurchase = order ? Math.floor((Date.now() - order.purchasedAt.getTime()) / 86_400_000) : null;
  return { ticket: row, order: order ?? null, security, daysSincePurchase };
}

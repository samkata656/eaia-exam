import type { Metadata } from "next";
import { TicketBoard } from "@/components/staff/TicketBoard";
import { requireStaff } from "@/lib/staff";
import { listTickets, parseFilters, ticketStats } from "@/lib/tickets";

export const metadata: Metadata = { title: "Tickets" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireStaff();
  const filters = parseFilters(await searchParams);
  const [tickets, stats] = await Promise.all([listTickets(filters), ticketStats()]);
  return (
    <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <TicketBoard initialTickets={tickets} initialStats={stats} initialFilters={filters} />
    </main>
  );
}

import { fail, ok } from "@/lib/http";
import { currentStaff } from "@/lib/staff";
import { listTickets, parseFilters, ticketStats } from "@/lib/tickets";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await currentStaff())) return fail(401, "unauthorized");
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const [tickets, stats] = await Promise.all([listTickets(parseFilters(sp)), ticketStats()]);
  return ok({ tickets, stats });
}

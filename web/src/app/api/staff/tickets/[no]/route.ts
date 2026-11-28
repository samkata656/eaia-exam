import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { TICKET_STATUSES } from "@/db/schema";
import { fail, ok, sameOrigin } from "@/lib/http";
import { currentStaff } from "@/lib/staff";
import { TICKET_NO_RE } from "@/lib/validation";

const patchSchema = z.object({
  status: z.enum(TICKET_STATUSES),
  note: z.string().trim().max(500).optional(),
});

/** Staff: change a ticket's status (e.g. close it). */
export async function PATCH(req: Request, ctx: { params: Promise<{ no: string }> }) {
  if (!sameOrigin(req)) return fail(403, "bad_origin");
  const staff = await currentStaff();
  if (!staff) return fail(401, "unauthorized");
  const { no } = await ctx.params;
  if (!TICKET_NO_RE.test(no)) return fail(400, "validation");

  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "validation");

  const reason = `Status set to ${parsed.data.status} by ${staff.name}${parsed.data.note ? ` – ${parsed.data.note}` : ""}`;
  const [row] = await db
    .update(schema.tickets)
    .set({ status: parsed.data.status, statusReason: reason, handledBy: staff.name })
    .where(eq(schema.tickets.ticketNo, no))
    .returning({ ticketNo: schema.tickets.ticketNo, status: schema.tickets.status });
  if (!row) return fail(404, "not_found");
  return ok({ ticket: row });
}

import { z } from "zod";
import { fail, ok, sameOrigin } from "@/lib/http";
import { callN8n } from "@/lib/n8n";
import { currentStaff } from "@/lib/staff";
import { TICKET_NO_RE } from "@/lib/validation";

const bodySchema = z.object({ reply: z.string().trim().min(5).max(5000) });

/** Staff: send the (edited) reply to the customer via n8n WF-4 -> status "Approved & sent". */
export async function POST(req: Request, ctx: { params: Promise<{ no: string }> }) {
  if (!sameOrigin(req)) return fail(403, "bad_origin");
  const staff = await currentStaff();
  if (!staff) return fail(401, "unauthorized");
  const { no } = await ctx.params;
  if (!TICKET_NO_RE.test(no)) return fail(400, "validation");
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "reply_invalid");

  const res = await callN8n<{ ok: boolean; code?: string }>("ht-send", { ticketNo: no, reply: parsed.data.reply, staffName: staff.name }, 30_000);
  if (res.error === "timeout") return fail(504, "n8n_timeout");
  if (res.error || !res.data) return fail(503, "n8n_unavailable");
  if (!res.data.ok) return fail(res.status || 502, (res.data.code || "send_failed").toLowerCase());
  return ok({ ticketNo: no });
}

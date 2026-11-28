import { and, eq, sql as dsql } from "drizzle-orm";
import { db, schema } from "@/db";
import { clientIp, fail, ok } from "@/lib/http";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";
import { trackInputSchema } from "@/lib/validation";

/**
 * Public: ticket status lookup. Requires ticket number AND the e-mail it was filed with,
 * checked on the server – a customer can never read someone else's ticket.
 */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const rl = await rateLimit("track", ip, LIMITS.track.limit, LIMITS.track.windowSec);
  if (!rl.allowed) return fail(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, "bad_request");
  }
  const parsed = trackInputSchema.safeParse(raw);
  if (!parsed.success) return fail(400, "validation");
  if (!(await verifyTurnstile(parsed.data.turnstileToken, ip))) return fail(403, "captcha_failed");

  const t = schema.tickets;
  const [row] = await db
    .select({
      ticketNo: t.ticketNo,
      status: t.status,
      createdAt: t.createdAt,
      finalReply: t.finalReply,
      repliedAt: t.repliedAt,
    })
    .from(t)
    .where(and(eq(t.ticketNo, parsed.data.ticketNo), eq(dsql`lower(${t.customerEmail})`, parsed.data.email.toLowerCase())))
    .limit(1);

  if (!row) return fail(404, "ticket_not_found");

  // Customers only see the reply once it has actually been sent to them.
  return ok({
    ticketNo: row.ticketNo,
    status: row.status,
    createdAt: row.createdAt,
    reply: row.repliedAt ? row.finalReply : null,
    repliedAt: row.repliedAt,
  });
}

import { clientIp, fail, ok } from "@/lib/http";
import { callN8n } from "@/lib/n8n";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { verifyTurnstile } from "@/lib/turnstile";
import { fieldErrors, ticketInputSchema } from "@/lib/validation";

type IntakeResponse =
  | { ok: true; ticketNo: string; urgent?: boolean }
  | { ok: false; code: string };

/**
 * Public: submit a support request.
 * Browser -> this route -> n8n WF-1 (internal network, Header Auth). The browser never sees n8n.
 */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const rl = await rateLimit("ticket", ip, LIMITS.ticket.limit, LIMITS.ticket.windowSec);
  if (!rl.allowed) return fail(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return fail(400, "bad_request");
  }
  const parsed = ticketInputSchema.safeParse(raw);
  if (!parsed.success) return fail(400, "validation", { fields: fieldErrors(parsed.error) });
  const input = parsed.data;

  if (!(await verifyTurnstile(input.turnstileToken, ip))) return fail(403, "captcha_failed");

  const res = await callN8n<IntakeResponse>("ht-intake", {
    name: input.name,
    email: input.email.toLowerCase(),
    orderNo: input.orderNo,
    message: input.message,
    photoPath: input.photoPath ?? null,
    lang: input.lang,
  });

  if (res.error === "timeout") return fail(504, "ai_timeout");
  if (res.error || !res.data) return fail(503, "service_unavailable");

  const data = res.data;
  if (data.ok) {
    return ok({ ticketNo: data.ticketNo, eta: data.urgent ? "urgent" : "standard" }, { status: 201 });
  }
  // R1: unknown order or e-mail mismatch -> one combined message (doesn't reveal which orders exist)
  if (data.code === "ORDER_NOT_FOUND" || data.code === "EMAIL_MISMATCH") return fail(422, "order_mismatch");
  if (data.code === "VALIDATION") return fail(400, "validation");
  return fail(502, "processing_failed");
}

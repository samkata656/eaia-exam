import { z } from "zod";
import { fail, ok, sameOrigin } from "@/lib/http";
import { callN8n } from "@/lib/n8n";
import { rateLimit } from "@/lib/rate-limit";
import { currentStaff } from "@/lib/staff";

const bodySchema = z.object({ message: z.string().trim().min(1).max(2000) });

/** Manager only: chat with the n8n analytics agent (WF-5). Memory is keyed by the manager's user id. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail(403, "bad_origin");
  const staff = await currentStaff();
  if (!staff) return fail(401, "unauthorized");
  if (staff.role !== "manager") return fail(403, "forbidden");
  const rl = await rateLimit("assistant", staff.userId, 30, 600);
  if (!rl.allowed) return fail(429, "rate_limited");

  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(400, "validation");

  const res = await callN8n<{ ok: boolean; answer?: string; code?: string }>("ht-assistant", {
    message: parsed.data.message,
    sessionId: staff.userId.replace(/[^a-zA-Z0-9_-]/g, ""),
  });
  if (res.error === "timeout") return fail(504, "n8n_timeout");
  if (res.error || !res.data) return fail(503, "n8n_unavailable");
  if (!res.data.ok) return fail(502, "assistant_failed");
  return ok({ answer: res.data.answer ?? "" });
}

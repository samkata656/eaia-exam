import { z } from "zod";

/** Order numbers look like HT-10421. */
export const ORDER_NO_RE = /^HT-\d{5}$/;
export const TICKET_NO_RE = /^TCK-\d{6}$/;

export const MAX_MESSAGE = 4000;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

const trimmed = (max: number) => z.string().trim().max(max);

/** Error codes are translated on the client (see lib/i18n.ts). */
export const ticketInputSchema = z.object({
  name: trimmed(120).min(1, "name_required"),
  email: trimmed(254).min(1, "email_required").pipe(z.email("email_invalid")),
  orderNo: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, "order_required")
    .regex(ORDER_NO_RE, "order_format"),
  message: trimmed(MAX_MESSAGE).min(10, "message_short"),
  photoPath: z
    .string()
    .regex(/^[a-f0-9]{32}\.(jpg|png|webp)$/, "photo_invalid")
    .optional()
    .nullable(),
  lang: z.enum(["bg", "en"]).default("bg"),
  turnstileToken: z.string().max(4096).optional().nullable(),
});
export type TicketInput = z.infer<typeof ticketInputSchema>;

export const trackInputSchema = z.object({
  ticketNo: z.string().trim().toUpperCase().regex(TICKET_NO_RE, "ticket_format"),
  email: trimmed(254).pipe(z.email("email_invalid")),
  turnstileToken: z.string().max(4096).optional().nullable(),
});
export type TrackInput = z.infer<typeof trackInputSchema>;

/** First error code per field – used for inline form messages. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

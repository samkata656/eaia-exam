import { clientIp, fail, ok } from "@/lib/http";
import { LIMITS, rateLimit } from "@/lib/rate-limit";
import { savePhoto } from "@/lib/uploads";
import { MAX_PHOTO_BYTES } from "@/lib/validation";

/**
 * Public: upload one product photo (JPG/PNG/WEBP, max 5 MB).
 * Write-only for anonymous users: the file goes to a private volume and only an opaque name comes back.
 * Nobody can read it except staff (signed URL) and n8n (read-only volume mount).
 */
export async function POST(req: Request) {
  const ip = clientIp(req);
  const rl = await rateLimit("upload", ip, LIMITS.upload.limit, LIMITS.upload.windowSec);
  if (!rl.allowed) return fail(429, "rate_limited", { retryAfterSec: rl.retryAfterSec });

  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_PHOTO_BYTES + 64 * 1024) return fail(413, "photo_too_big");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail(400, "bad_request");
  }
  const file = form.get("photo");
  if (!(file instanceof File)) return fail(400, "photo_empty");

  const saved = await savePhoto(file);
  if (!saved.ok) return fail(saved.code === "photo_too_big" ? 413 : 415, saved.code);
  return ok({ photoPath: saved.path }, { status: 201 });
}

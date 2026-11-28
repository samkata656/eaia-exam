import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { MAX_PHOTO_BYTES } from "./validation";

const dir = () => process.env.UPLOAD_DIR || "/data/uploads";
const NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

type Kind = { ext: "jpg" | "png" | "webp"; mime: string };

/** Detect the real image type from magic bytes – never trust the client's Content-Type or filename. */
export function sniffImage(buf: Uint8Array): Kind | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (buf.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => buf[i] === b))
    return { ext: "png", mime: "image/png" };
  if (
    buf.length >= 12 &&
    String.fromCharCode(...buf.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...buf.subarray(8, 12)) === "WEBP"
  )
    return { ext: "webp", mime: "image/webp" };
  return null;
}

export type SaveResult = { ok: true; path: string } | { ok: false; code: "photo_too_big" | "photo_type" | "photo_empty" };

/** Stores the photo under a random name in the private uploads volume. Returns the opaque file name. */
export async function savePhoto(file: File): Promise<SaveResult> {
  if (file.size === 0) return { ok: false, code: "photo_empty" };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, code: "photo_too_big" };
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf.byteLength > MAX_PHOTO_BYTES) return { ok: false, code: "photo_too_big" };
  const kind = sniffImage(buf);
  if (!kind) return { ok: false, code: "photo_type" };
  const name = `${randomBytes(16).toString("hex")}.${kind.ext}`;
  await mkdir(dir(), { recursive: true });
  await writeFile(join(dir(), name), buf, { flag: "wx", mode: 0o640 });
  return { ok: true, path: name };
}

const secret = () => {
  const s = process.env.FILE_SIGNING_SECRET;
  if (!s) throw new Error("FILE_SIGNING_SECRET is not set");
  return s;
};
const mac = (payload: string) => createHmac("sha256", secret()).update(payload).digest("base64url");

/** Short-lived signed URL for staff to view a photo (replaces Supabase Storage signed URLs). */
export function signPhotoUrl(name: string, ttlSec = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = `${name}.${exp}`;
  return `/api/files/${Buffer.from(payload).toString("base64url")}.${mac(payload)}`;
}

export function verifyPhotoToken(token: string): string | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = Buffer.from(token.slice(0, dot), "base64url").toString();
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(mac(payload));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const sep = payload.lastIndexOf(".");
  const name = payload.slice(0, sep);
  const exp = Number(payload.slice(sep + 1));
  if (!NAME_RE.test(name) || !Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  return name;
}

export async function readPhoto(name: string): Promise<{ data: Buffer; mime: string } | null> {
  if (!NAME_RE.test(name)) return null;
  try {
    const data = await readFile(join(dir(), name));
    const kind = sniffImage(data);
    return kind ? { data, mime: kind.mime } : null;
  } catch {
    return null;
  }
}

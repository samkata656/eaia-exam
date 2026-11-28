import "server-only";
import { NextResponse } from "next/server";

/** Consistent JSON error shape: { ok:false, code, fields? }. Codes are translated by the client. */
export function fail(status: number, code: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, code, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

export function ok(body: Record<string, unknown>, init?: ResponseInit) {
  return NextResponse.json({ ok: true, ...body }, { ...init, headers: { "Cache-Control": "no-store", ...init?.headers } });
}

/**
 * Client IP for rate limiting. Only trusts X-Forwarded-For hops added by our own proxies
 * (TRUSTED_PROXY_HOPS=1 behind NGINX Proxy Manager), so clients can't spoof it.
 */
export function clientIp(req: Request): string {
  const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 0);
  const xff = req.headers.get("x-forwarded-for");
  if (hops > 0 && xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    const ip = parts[parts.length - hops];
    if (ip) return ip;
  }
  return req.headers.get("x-real-ip") ?? "local";
}

/** Reject cross-site POSTs (cheap CSRF guard for cookie-authenticated staff routes). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // same-origin fetches from older browsers / server tools
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

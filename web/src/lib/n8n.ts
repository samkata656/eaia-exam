import "server-only";

/**
 * Server-side calls to n8n webhooks over the internal Docker network.
 * The URL and the secret header never reach the browser.
 */
export type N8nResult<T> = { status: number; data: T | null; error?: "timeout" | "unreachable" | "bad_response" };

export async function callN8n<T = unknown>(path: string, body: unknown, timeoutMs = 90_000): Promise<N8nResult<T>> {
  const base = process.env.N8N_BASE_URL;
  const header = process.env.N8N_WEBHOOK_HEADER_NAME || "X-HomeTech-Key";
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (!base || !secret) return { status: 0, data: null, error: "unreachable" };

  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/webhook/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [header]: secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    const text = await res.text();
    try {
      return { status: res.status, data: text ? (JSON.parse(text) as T) : null };
    } catch {
      return { status: res.status, data: null, error: "bad_response" };
    }
  } catch (err) {
    const name = (err as Error)?.name;
    return { status: 0, data: null, error: name === "TimeoutError" || name === "AbortError" ? "timeout" : "unreachable" };
  }
}

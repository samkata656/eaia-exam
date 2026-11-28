import "server-only";

/**
 * Read at request time (rendered by the server into the page), so one Docker image works for any host.
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY is accepted as an alias; bracket access stops Next from inlining it at build time.
 */
export const turnstileSiteKey = () => process.env.TURNSTILE_SITE_KEY || process.env["NEXT_PUBLIC_" + "TURNSTILE_SITE_KEY"] || "";

/** Server-side Cloudflare Turnstile check. Disabled (always passes) when no secret is configured. */
export async function verifyTurnstile(token: string | null | undefined, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;
  if (!token) return false;
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip && ip !== "local") body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

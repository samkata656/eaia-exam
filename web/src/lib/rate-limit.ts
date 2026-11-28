import "server-only";
import { sql } from "@/db";

export type RateLimitResult = { allowed: boolean; remaining: number; retryAfterSec: number };

/**
 * Fixed-window limiter stored in Postgres (`rate_limits`), so limits survive restarts
 * and work the same with several app replicas. One atomic upsert per request.
 */
export async function rateLimit(bucket: string, id: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const key = `${bucket}:${id}`;
  const rows = await sql<{ count: number; window_start: Date }[]>`
    insert into rate_limits (key, window_start, count)
    values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}) then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec}) then now() else rate_limits.window_start end
    returning count, window_start`;
  const { count, window_start } = rows[0];
  const elapsed = (Date.now() - new Date(window_start).getTime()) / 1000;
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    retryAfterSec: Math.max(1, Math.ceil(windowSec - elapsed)),
  };
}

/** Public endpoint budgets (per client IP). */
export const LIMITS = {
  ticket: { limit: 20, windowSec: 600 }, // mentors may test many scenarios from one office IP
  track: { limit: 40, windowSec: 600 },
  upload: { limit: 20, windowSec: 600 },
} as const;

import { sql } from "@/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await sql`select 1`;
    return Response.json({ ok: true, version: process.env.APP_VERSION ?? "dev" });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}

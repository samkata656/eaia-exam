import "server-only";
import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { auth } from "./auth";

export type Staff = { userId: string; name: string; email: string; role: "agent" | "manager" };

/**
 * Data Access Layer: the single place that decides who is staff.
 * A valid session is NOT enough – the user must be in `staff` with approved = true.
 * Every staff page and staff API route goes through here (server-side), so an unapproved
 * user who manages to log in still gets no data.
 */
export async function currentStaff(): Promise<Staff | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return null;
  const [row] = await db
    .select({ role: schema.staff.role, approved: schema.staff.approved })
    .from(schema.staff)
    .where(eq(schema.staff.userId, session.user.id))
    .limit(1);
  if (!row?.approved) return null;
  return { userId: session.user.id, name: session.user.name, email: session.user.email, role: row.role };
}

/** For pages: redirect to /login when not approved staff. */
export async function requireStaff(role?: "manager"): Promise<Staff> {
  const s = await currentStaff();
  if (!s) redirect("/login");
  if (role === "manager" && s.role !== "manager") redirect("/dashboard");
  return s;
}

export async function isLoggedInButNotStaff(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return false;
  return !(await currentStaff());
}

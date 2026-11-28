import "server-only";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;

type Globals = { __htSql?: ReturnType<typeof postgres> };
const g = globalThis as unknown as Globals;

/** One pooled connection per server process (survives Next dev hot reloads). */
export const sql =
  g.__htSql ??
  postgres(url ?? "postgres://invalid", {
    max: 10,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
  });
if (process.env.NODE_ENV !== "production") g.__htSql = sql;

export const db = drizzle(sql, { schema });
export { schema };

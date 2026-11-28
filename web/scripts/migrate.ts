/**
 * One-shot DB setup, run by the `migrate` compose service before the app starts:
 *   1. Drizzle migrations (./drizzle)
 *   2. least-privilege grants for the n8n_rw / assistant_ro roles
 *   3. seed: Appendix-B orders (insert-only) + staff accounts from env
 * Bundled to scripts/migrate.mjs by esbuild (see Dockerfile) – no TS runtime needed in production.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { SEED_ORDERS, purchaseDate } from "../src/lib/seed-data";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is required");

const sql = postgres(url, { max: 1, onnotice: () => {} });

async function grants() {
  // n8n workflows: read orders, write tickets/logs/kb. Nothing else in `public`.
  // Chat memory lives in its own `agent` schema – the only place n8n_rw may create tables
  // (n8n's Postgres Chat Memory node always runs CREATE TABLE IF NOT EXISTS).
  await sql.unsafe(`
    GRANT SELECT ON orders TO n8n_rw;
    GRANT SELECT, INSERT, UPDATE ON tickets TO n8n_rw;
    GRANT SELECT, INSERT, UPDATE, DELETE ON kb_documents TO n8n_rw;
    GRANT SELECT, INSERT ON security_log, error_log TO n8n_rw;
    GRANT USAGE, SELECT ON SEQUENCE ticket_no_seq, security_log_id_seq, error_log_id_seq TO n8n_rw;
    CREATE SCHEMA IF NOT EXISTS agent;
    GRANT USAGE, CREATE ON SCHEMA agent TO n8n_rw;
    -- manager assistant: read-only view of tickets and orders
    GRANT SELECT ON tickets, orders TO assistant_ro;
  `);
}

async function seedOrders() {
  const demo = process.env.DEMO_CUSTOMER_EMAIL?.trim();
  const reset = process.env.SEED_RESET_ORDERS === "true";
  for (const o of SEED_ORDERS) {
    const email = o.demoInbox && demo ? demo : o.customerEmail;
    const purchasedAt = purchaseDate(o).toISOString();
    if (reset) {
      await sql`
        insert into orders ${sql({ order_no: o.orderNo, customer_name: o.customerName, customer_email: email, product: o.product, purchased_at: purchasedAt, amount_eur: o.amountEur.toFixed(2), delivery_status: o.deliveryStatus })}
        on conflict (order_no) do update set customer_email = excluded.customer_email, purchased_at = excluded.purchased_at,
          amount_eur = excluded.amount_eur, delivery_status = excluded.delivery_status, product = excluded.product, customer_name = excluded.customer_name`;
    } else {
      await sql`
        insert into orders ${sql({ order_no: o.orderNo, customer_name: o.customerName, customer_email: email, product: o.product, purchased_at: purchasedAt, amount_eur: o.amountEur.toFixed(2), delivery_status: o.deliveryStatus })}
        on conflict (order_no) do nothing`;
      if (o.demoInbox && demo) {
        await sql`update orders set customer_email = ${demo} where order_no = ${o.orderNo}`;
      }
    }
  }
  console.log(`[seed] orders ok (${SEED_ORDERS.length}${reset ? ", dates reset" : ""})`);
}

async function seedStaff(email: string | undefined, password: string | undefined, name: string, role: "agent" | "manager") {
  if (!email || !password) {
    console.log(`[seed] ${role}: skipped (no SEED_${role.toUpperCase()}_EMAIL/PASSWORD)`);
    return;
  }
  const [existing] = await sql<{ id: string }[]>`select id from "user" where email = ${email.toLowerCase()}`;
  let userId = existing?.id;
  if (!userId) {
    userId = randomUUID();
    const hash = await hashPassword(password);
    await sql.begin(async (tx) => {
      await tx`insert into "user" (id, name, email, email_verified) values (${userId!}, ${name}, ${email.toLowerCase()}, true)`;
      await tx`insert into account (id, account_id, provider_id, user_id, password) values (${randomUUID()}, ${userId!}, 'credential', ${userId!}, ${hash})`;
    });
    console.log(`[seed] ${role}: created ${email}`);
  }
  await sql`insert into staff (user_id, role, approved) values (${userId}, ${role}, true)
            on conflict (user_id) do update set role = excluded.role, approved = true`;
}

async function main() {
  await migrate(drizzle(sql), { migrationsFolder: process.env.MIGRATIONS_DIR ?? "./drizzle" });
  console.log("[migrate] migrations applied");
  await grants();
  console.log("[migrate] grants applied");
  await seedOrders();
  await seedStaff(process.env.SEED_AGENT_EMAIL, process.env.SEED_AGENT_PASSWORD, "Support Agent", "agent");
  await seedStaff(process.env.SEED_MANAGER_EMAIL, process.env.SEED_MANAGER_PASSWORD, "Support Manager", "manager");
}

main()
  .then(() => sql.end())
  .catch(async (err) => {
    console.error("[migrate] FAILED:", err);
    await sql.end();
    process.exit(1);
  });

import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSequence,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
  vector,
} from "drizzle-orm/pg-core";

/** Dimension of the OpenAI embedding model (text-embedding-3-small). Change here + regenerate migration if the model changes. */
export const EMBEDDING_DIMENSIONS = 1536;

// ---------------------------------------------------------------- enums
export const ticketStatus = pgEnum("ticket_status", [
  "New",
  "Auto-answered",
  "Waiting for approval",
  "Approved & sent",
  "Rejected",
  "Manual review",
  "Closed",
]);
export const department = pgEnum("department", [
  "Technical support",
  "Returns & refunds",
  "Shipping & delivery",
  "Billing & invoices",
  "Other",
]);
export const urgency = pgEnum("urgency", ["Low", "Medium", "High"]);
export const staffRole = pgEnum("staff_role", ["agent", "manager"]);

// ---------------------------------------------------------------- business tables
export const orders = pgTable("orders", {
  orderNo: text("order_no").primaryKey(),
  customerName: text("customer_name").notNull(),
  customerEmail: text("customer_email").notNull(),
  product: text("product").notNull(),
  purchasedAt: timestamp("purchased_at", { withTimezone: true }).notNull(),
  amountEur: numeric("amount_eur", { precision: 10, scale: 2 }).notNull(),
  deliveryStatus: text("delivery_status").notNull(),
});

export const ticketNoSeq = pgSequence("ticket_no_seq", { startWith: 1001 });

export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketNo: text("ticket_no")
      .notNull()
      .unique()
      .default(sql`'TCK-' || lpad(nextval('ticket_no_seq')::text, 6, '0')`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    orderNo: text("order_no")
      .notNull()
      .references(() => orders.orderNo),
    customerName: text("customer_name").notNull(),
    customerEmail: text("customer_email").notNull(),
    message: text("message").notNull(),
    photoPath: text("photo_path"),
    photoDescription: text("photo_description"),
    language: text("language"),
    department: department("department"),
    sentiment: text("sentiment"),
    sentimentStrength: real("sentiment_strength"),
    sentimentConfidence: real("sentiment_confidence"),
    urgency: urgency("urgency").notNull().default("Low"),
    intent: text("intent"),
    aiSummary: text("ai_summary"),
    aiDraft: text("ai_draft"),
    finalReply: text("final_reply"),
    answerFoundInKb: boolean("answer_found_in_kb"),
    refundRequested: boolean("refund_requested").notNull().default(false),
    refundAmount: numeric("refund_amount", { precision: 10, scale: 2 }),
    policyRule: text("policy_rule"),
    status: ticketStatus("status").notNull().default("New"),
    statusReason: text("status_reason"),
    handledBy: text("handled_by"),
    repliedAt: timestamp("replied_at", { withTimezone: true }),
  },
  (t) => [
    index("tickets_status_idx").on(t.status),
    index("tickets_created_idx").on(t.createdAt),
    index("tickets_order_idx").on(t.orderNo),
  ],
);

/** Knowledge-base chunks. Column names follow the n8n PGVector Store node (id, text, metadata, embedding). */
export const kbDocuments = pgTable(
  "kb_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    text: text("text").notNull(),
    metadata: jsonb("metadata").notNull().default({}),
    embedding: vector("embedding", { dimensions: EMBEDDING_DIMENSIONS }),
  },
  (t) => [
    index("kb_documents_embedding_idx").using("hnsw", t.embedding.op("vector_cosine_ops")),
    index("kb_documents_source_idx").using("btree", sql`(${t.metadata} ->> 'source')`),
  ],
);

export const securityLog = pgTable("security_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  sourceField: text("source_field").notNull(),
  originalText: text("original_text").notNull(),
  reason: text("reason").notNull(),
  detector: text("detector"),
  ticketNo: text("ticket_no"),
});

export const errorLog = pgTable("error_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  workflow: text("workflow").notNull(),
  node: text("node"),
  message: text("message").notNull(),
  executionUrl: text("execution_url"),
  executionId: text("execution_id"),
});

/** Fixed-window rate limiter state for public endpoints (survives restarts). */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});

/** Postgres Chat Memory for the manager assistant (same shape the n8n node creates). */
export const n8nChatHistories = pgTable("n8n_chat_histories", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  sessionId: text("session_id").notNull(),
  message: jsonb("message").notNull(),
});

// ---------------------------------------------------------------- auth (Better Auth core schema)
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Approved support staff. Logging in is not enough: a user must be listed here with approved = true. */
export const staff = pgTable("staff", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  role: staffRole("role").notNull().default("agent"),
  approved: boolean("approved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const TICKET_STATUSES = ticketStatus.enumValues;
export const DEPARTMENTS = department.enumValues;
export const URGENCIES = urgency.enumValues;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export type Department = (typeof DEPARTMENTS)[number];
export type Urgency = (typeof URGENCIES)[number];

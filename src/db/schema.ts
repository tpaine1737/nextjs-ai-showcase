import {
  integer,
  jsonb,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const CHANNELS = ["email", "chat", "form"] as const;
export const CATEGORIES = [
  "billing",
  "bug",
  "feature_request",
  "account",
  "other",
] as const;
export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export const SENTIMENTS = ["negative", "neutral", "positive"] as const;

export type Channel = (typeof CHANNELS)[number];
export type Category = (typeof CATEGORIES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Sentiment = (typeof SENTIMENTS)[number];

export const channelEnum = pgEnum("channel", CHANNELS);
export const categoryEnum = pgEnum("category", CATEGORIES);
export const priorityEnum = pgEnum("priority", PRIORITIES);
export const sentimentEnum = pgEnum("sentiment", SENTIMENTS);

export type Entity = {
  type: "order_id" | "email" | "amount" | "product" | "date";
  value: string;
};

/** A raw customer message, exactly as it arrived. */
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  customerName: text("customer_name").notNull(),
  channel: channelEnum("channel").notNull(),
  body: text("body").notNull(),
  /** Set by the submit form so a double submit cannot create two rows. */
  idempotencyKey: text("idempotency_key").unique(),
  /** Millisecond precision: this is the keyset pagination sort key. */
  createdAt: timestamp("created_at", { withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow(),
});

/** The structured result the AI step produced for one message. */
export const triages = pgTable("triages", {
  id: serial("id").primaryKey(),
  messageId: integer("message_id")
    .notNull()
    .unique()
    .references(() => messages.id, { onDelete: "cascade" }),
  category: categoryEnum("category").notNull(),
  priority: priorityEnum("priority").notNull(),
  sentiment: sentimentEnum("sentiment").notNull(),
  summary: text("summary").notNull(),
  suggestedReply: text("suggested_reply").notNull(),
  entities: jsonb("entities").$type<Entity[]>().notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  attempts: integer("attempts").notNull(),
  latencyMs: integer("latency_ms").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type MessageRow = typeof messages.$inferSelect;
export type TriageRow = typeof triages.$inferSelect;

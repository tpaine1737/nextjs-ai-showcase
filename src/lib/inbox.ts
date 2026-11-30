import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Db } from "@/db/create";
import {
  CATEGORIES,
  PRIORITIES,
  messages,
  triages,
  type Category,
  type MessageRow,
  type Priority,
  type TriageRow,
} from "@/db/schema";

export const PAGE_SIZE = 25;

/** Position in the list: the (created_at, id) of a row. */
export type Cursor = { createdAt: Date; id: number };

export type InboxFilters = {
  category?: Category;
  priority?: Priority;
  /** Rows strictly older than this cursor (next page). */
  before?: Cursor;
  /** Rows strictly newer than this cursor (previous page). */
  after?: Cursor;
};

export type InboxItem = MessageRow & { triage: TriageRow | null };

export type InboxPage = {
  items: InboxItem[];
  /** Cursor for the next (older) page, or null on the last page. */
  older: string | null;
  /** Cursor for the previous (newer) page, or null on the first page. */
  newer: string | null;
};

export function encodeCursor(item: Pick<MessageRow, "createdAt" | "id">): string {
  return `${item.createdAt.getTime()}.${item.id}`;
}

export function decodeCursor(value: string | undefined): Cursor | undefined {
  const match = value?.match(/^(\d{1,15})\.(\d{1,10})$/);
  if (!match) return undefined;
  return { createdAt: new Date(Number(match[1])), id: Number(match[2]) };
}

/** Parses untrusted search params into filters, ignoring unknown values. */
export function parseFilters(params: Record<string, string | string[] | undefined>): InboxFilters {
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const before = decodeCursor(one("before"));
  return {
    category: CATEGORIES.find((c) => c === one("category")),
    priority: PRIORITIES.find((p) => p === one("priority")),
    before,
    after: before ? undefined : decodeCursor(one("after")),
  };
}

/**
 * Inbox list in one query: messages joined to their triage, filtered in SQL,
 * keyset pagination on (created_at, id) so every page costs the same as the
 * first. Reads PAGE_SIZE + 1 rows to know whether another page exists,
 * instead of counting the whole table.
 */
export async function listInbox(db: Db, filters: InboxFilters): Promise<InboxPage> {
  const conditions: SQL[] = [];
  if (filters.category) conditions.push(eq(triages.category, filters.category));
  if (filters.priority) conditions.push(eq(triages.priority, filters.priority));

  const goingBack = Boolean(filters.after);
  const cursor = filters.after ?? filters.before;
  if (cursor) {
    conditions.push(
      goingBack
        ? sql`(${messages.createdAt}, ${messages.id}) > (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id})`
        : sql`(${messages.createdAt}, ${messages.id}) < (${cursor.createdAt.toISOString()}::timestamptz, ${cursor.id})`,
    );
  }

  // Filtering on triage columns needs the inner join; otherwise keep messages without a triage.
  const filtered = Boolean(filters.category || filters.priority);
  const base = db.select({ message: messages, triage: triages }).from(messages);
  const joined = filtered
    ? base.innerJoin(triages, eq(triages.messageId, messages.id))
    : base.leftJoin(triages, eq(triages.messageId, messages.id));

  const rows = await joined
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(
      ...(goingBack
        ? [asc(messages.createdAt), asc(messages.id)]
        : [desc(messages.createdAt), desc(messages.id)]),
    )
    .limit(PAGE_SIZE + 1);

  const hasMore = rows.length > PAGE_SIZE;
  const pageRows = rows.slice(0, PAGE_SIZE);
  if (goingBack) pageRows.reverse();
  const items = pageRows.map((row) => ({ ...row.message, triage: row.triage }));

  const first = items[0];
  const last = items.at(-1);
  return {
    items,
    older: last && (goingBack || hasMore) ? encodeCursor(last) : null,
    newer: first && (goingBack ? hasMore : Boolean(filters.before)) ? encodeCursor(first) : null,
  };
}

export type InboxStats = {
  total: number;
  matching: number;
  byCategory: Record<Category, number>;
  urgent: number;
};

/**
 * All counts in one aggregate query. Rendered in its own Suspense boundary,
 * so the list never waits for it.
 */
export async function getStats(db: Db, filters: Pick<InboxFilters, "category" | "priority"> = {}): Promise<InboxStats> {
  const matchCategory = filters.category ? sql`${triages.category} = ${filters.category}` : sql`true`;
  const matchPriority = filters.priority ? sql`${triages.priority} = ${filters.priority}` : sql`true`;

  const [row] = await db
    .select({
      total: sql<number>`count(*)::int`,
      matching: sql<number>`count(*) filter (where ${matchCategory} and ${matchPriority})::int`,
      urgent: sql<number>`count(*) filter (where ${triages.priority} = 'urgent')::int`,
      billing: sql<number>`count(*) filter (where ${triages.category} = 'billing')::int`,
      bug: sql<number>`count(*) filter (where ${triages.category} = 'bug')::int`,
      featureRequest: sql<number>`count(*) filter (where ${triages.category} = 'feature_request')::int`,
      account: sql<number>`count(*) filter (where ${triages.category} = 'account')::int`,
      other: sql<number>`count(*) filter (where ${triages.category} = 'other')::int`,
    })
    .from(triages);

  return {
    total: row.total,
    matching: row.matching,
    urgent: row.urgent,
    byCategory: {
      billing: row.billing,
      bug: row.bug,
      feature_request: row.featureRequest,
      account: row.account,
      other: row.other,
    },
  };
}

export async function getMessage(db: Db, id: number): Promise<InboxItem | null> {
  const [row] = await db
    .select({ message: messages, triage: triages })
    .from(messages)
    .leftJoin(triages, eq(triages.messageId, messages.id))
    .where(eq(messages.id, id));
  if (!row) return null;
  return { ...row.message, triage: row.triage };
}

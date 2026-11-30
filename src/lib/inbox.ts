import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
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

export type InboxFilters = {
  category?: Category;
  priority?: Priority;
  page: number;
};

export type InboxItem = MessageRow & { triage: TriageRow | null };

export type InboxPage = {
  items: InboxItem[];
  total: number;
  page: number;
  pageCount: number;
};

/** Parses untrusted search params into filters, ignoring unknown values. */
export function parseFilters(params: Record<string, string | string[] | undefined>): InboxFilters {
  const one = (key: string) => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const category = CATEGORIES.find((c) => c === one("category"));
  const priority = PRIORITIES.find((p) => p === one("priority"));
  const page = Math.max(1, Math.floor(Number(one("page")) || 1));
  return { category, priority, page };
}

/**
 * Inbox list: newest messages first, optional category / priority filter,
 * page-number pagination. One query for the page, then the triage of each
 * row, then a count for the page links.
 */
export async function listInbox(db: Db, filters: InboxFilters): Promise<InboxPage> {
  const conditions: SQL[] = [];
  if (filters.category) {
    conditions.push(
      inArray(
        messages.id,
        db.select({ id: triages.messageId }).from(triages).where(eq(triages.category, filters.category)),
      ),
    );
  }
  if (filters.priority) {
    conditions.push(
      inArray(
        messages.id,
        db.select({ id: triages.messageId }).from(triages).where(eq(triages.priority, filters.priority)),
      ),
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(messages)
    .where(where)
    .orderBy(desc(messages.createdAt))
    .limit(PAGE_SIZE)
    .offset((filters.page - 1) * PAGE_SIZE);

  const items: InboxItem[] = [];
  for (const row of rows) {
    const [triage] = await db.select().from(triages).where(eq(triages.messageId, row.id));
    items.push({ ...row, triage: triage ?? null });
  }

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(messages)
    .where(where);

  return {
    items,
    total: count,
    page: filters.page,
    pageCount: Math.max(1, Math.ceil(count / PAGE_SIZE)),
  };
}

export type InboxStats = {
  total: number;
  byCategory: Record<Category, number>;
  urgentOpen: number;
};

export async function getStats(db: Db): Promise<InboxStats> {
  const rows = await db
    .select({ category: triages.category, count: sql<number>`count(*)::int` })
    .from(triages)
    .groupBy(triages.category);
  const [{ urgent }] = await db
    .select({ urgent: sql<number>`count(*)::int` })
    .from(triages)
    .where(eq(triages.priority, "urgent"));

  const byCategory = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  let total = 0;
  for (const row of rows) {
    byCategory[row.category] = row.count;
    total += row.count;
  }
  return { total, byCategory, urgentOpen: urgent };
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

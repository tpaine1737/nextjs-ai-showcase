/**
 * The inbox query as it was before the performance PR, kept only so the
 * benchmark can compare both versions on the same data. Not used by the app.
 *
 * Problems it has on a large table:
 * - OFFSET pagination: page 400 makes Postgres read and discard 9,975 rows
 * - N+1: one query for the page, then one query per row for its triage
 * - a full count(*) on every request, before anything can render
 */
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { Db } from "../../src/db/create";
import { messages, triages, type Category, type MessageRow, type Priority, type TriageRow } from "../../src/db/schema";

export const PAGE_SIZE = 25;

export type InboxItem = MessageRow & { triage: TriageRow | null };

export async function listInboxLegacy(
  db: Db,
  filters: { category?: Category; priority?: Priority; page: number },
) {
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

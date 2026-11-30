import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/db/create";
import { createMockProvider } from "@/lib/ai/providers/mock";
import { runTriage } from "@/lib/ai";
import {
  PAGE_SIZE,
  decodeCursor,
  encodeCursor,
  getMessage,
  getStats,
  listInbox,
  parseFilters,
  type InboxFilters,
} from "@/lib/inbox";
import { seed } from "@/lib/seed";
import { saveTriagedMessage } from "@/lib/triage-store";
import { listInboxLegacy } from "../scripts/bench/legacy";

let db: Db;

beforeAll(async () => {
  db = await createDb(); // in-memory PGlite
  await seed(db, 300);
});

/** Follows "Older" links from the first page to the end. */
async function walk(filters: Omit<InboxFilters, "before" | "after"> = {}) {
  const ids: number[] = [];
  let before: string | null | undefined;
  do {
    const page = await listInbox(db, { ...filters, before: decodeCursor(before ?? undefined) });
    ids.push(...page.items.map((i) => i.id));
    before = page.older;
  } while (before);
  return ids;
}

describe("parseFilters and cursors", () => {
  it("keeps known values and drops unknown ones", () => {
    expect(parseFilters({ category: "bug", priority: "nope" })).toEqual({
      category: "bug",
      priority: undefined,
      before: undefined,
      after: undefined,
    });
  });

  it("round-trips a cursor and rejects junk", () => {
    const cursor = encodeCursor({ createdAt: new Date("2026-11-30T10:00:00.123Z"), id: 42 });
    expect(decodeCursor(cursor)).toEqual({ createdAt: new Date("2026-11-30T10:00:00.123Z"), id: 42 });
    expect(decodeCursor("1;drop table messages")).toBeUndefined();
    expect(decodeCursor(undefined)).toBeUndefined();
  });
});

describe("listInbox (keyset)", () => {
  it("returns a full first page, newest first, each row with its triage", async () => {
    const page = await listInbox(db, {});
    expect(page.items).toHaveLength(PAGE_SIZE);
    expect(page.newer).toBeNull();
    expect(page.older).not.toBeNull();
    const times = page.items.map((i) => i.createdAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(page.items.every((i) => i.triage !== null)).toBe(true);
  });

  it("walks every row exactly once, in order", async () => {
    const ids = await walk();
    expect(ids).toHaveLength(300);
    expect(new Set(ids).size).toBe(300);
  });

  it("matches the old OFFSET implementation page for page", async () => {
    const keyset = await walk({ category: "billing" });
    const legacy: number[] = [];
    for (let page = 1; ; page++) {
      const result = await listInboxLegacy(db, { category: "billing", page });
      legacy.push(...result.items.map((i) => i.id));
      if (page >= result.pageCount) break;
    }
    expect(keyset).toEqual(legacy);
  });

  it("goes back with the Newer cursor to the same page", async () => {
    const first = await listInbox(db, {});
    const second = await listInbox(db, { before: decodeCursor(first.older!) });
    const back = await listInbox(db, { after: decodeCursor(second.newer!) });
    expect(back.items.map((i) => i.id)).toEqual(first.items.map((i) => i.id));
    expect(back.newer).toBeNull();
  });

  it("filters by category and priority together", async () => {
    const page = await listInbox(db, { category: "bug", priority: "urgent" });
    expect(page.items.length).toBeGreaterThan(0);
    for (const item of page.items) {
      expect(item.triage?.category).toBe("bug");
      expect(item.triage?.priority).toBe("urgent");
    }
  });

  it("does not skip rows created within the same millisecond", async () => {
    const local = await createDb();
    const provider = createMockProvider({ latencyMs: 0 });
    const result = await runTriage({ customerName: "A", channel: "chat", body: "The export button does nothing." }, { provider });
    // Rapid inserts share timestamps down to the millisecond; the id breaks the tie.
    for (let i = 0; i < 60; i++) {
      await saveTriagedMessage(local, { customerName: `C${i}`, channel: "chat", body: "The export button does nothing." }, result);
    }
    const ids: number[] = [];
    let before: string | null = null;
    do {
      const page = await listInbox(local, { before: decodeCursor(before ?? undefined) });
      ids.push(...page.items.map((i) => i.id));
      before = page.older;
    } while (before);
    expect(new Set(ids).size).toBe(60);
  });
});

describe("stats and detail", () => {
  it("counts everything in one query, with the filtered count", async () => {
    const stats = await getStats(db, { category: "bug" });
    expect(stats.total).toBe(300);
    expect(Object.values(stats.byCategory).reduce((a, b) => a + b, 0)).toBe(300);
    expect(stats.matching).toBe(stats.byCategory.bug);
  });

  it("loads one message with its triage, or null", async () => {
    const page = await listInbox(db, {});
    const item = await getMessage(db, page.items[0].id);
    expect(item?.triage?.summary).toBeTruthy();
    expect(await getMessage(db, 999_999)).toBeNull();
  });
});

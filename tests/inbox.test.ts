import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/db/create";
import { PAGE_SIZE, getMessage, getStats, listInbox, parseFilters } from "@/lib/inbox";
import { seed } from "@/lib/seed";

let db: Db;

beforeAll(async () => {
  db = await createDb(); // in-memory PGlite
  await seed(db, 300);
});

describe("parseFilters", () => {
  it("keeps known values and drops unknown ones", () => {
    expect(parseFilters({ category: "bug", priority: "nope", page: "3" })).toEqual({
      category: "bug",
      priority: undefined,
      page: 3,
    });
    expect(parseFilters({ page: "-4" }).page).toBe(1);
  });
});

describe("listInbox", () => {
  it("returns a full first page, newest first, each row with its triage", async () => {
    const page = await listInbox(db, { page: 1 });
    expect(page.items).toHaveLength(PAGE_SIZE);
    expect(page.total).toBe(300);
    const times = page.items.map((i) => i.createdAt.getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(page.items.every((i) => i.triage !== null)).toBe(true);
  });

  it("filters by category and priority together", async () => {
    const page = await listInbox(db, { category: "bug", priority: "urgent", page: 1 });
    expect(page.total).toBeGreaterThan(0);
    for (const item of page.items) {
      expect(item.triage?.category).toBe("bug");
      expect(item.triage?.priority).toBe("urgent");
    }
  });

  it("walks every page without duplicates", async () => {
    const first = await listInbox(db, { page: 1 });
    const seen = new Set<number>();
    for (let p = 1; p <= first.pageCount; p++) {
      const page = await listInbox(db, { page: p });
      for (const item of page.items) seen.add(item.id);
    }
    expect(seen.size).toBe(300);
  });
});

describe("stats and detail", () => {
  it("counts every triage once", async () => {
    const stats = await getStats(db);
    expect(stats.total).toBe(300);
    expect(Object.values(stats.byCategory).reduce((a, b) => a + b, 0)).toBe(300);
  });

  it("loads one message with its triage, or null", async () => {
    const page = await listInbox(db, { page: 1 });
    const item = await getMessage(db, page.items[0].id);
    expect(item?.triage?.summary).toBeTruthy();
    expect(await getMessage(db, 999_999)).toBeNull();
  });
});

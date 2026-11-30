/**
 * Inbox query benchmark: the version before the performance PR
 * (OFFSET + N+1 + count) against the keyset JOIN, on the same seeded data.
 *
 * Usage: npm run bench            (20,000 rows)
 *        npm run bench -- 50000
 * Writes docs/perf-results.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { sql } from "drizzle-orm";
import { createDb, rowsOf } from "../../src/db/create";
import { decodeCursor, encodeCursor, getStats, listInbox, type InboxFilters } from "../../src/lib/inbox";
import { seed } from "../../src/lib/seed";
import { listInboxLegacy } from "./legacy";

const ROWS = Number(process.argv[2] ?? 20_000);
const RUNS = 30;
const WARMUP = 5;
const DEEP_PAGE = Math.floor(ROWS / 2 / 25); // halfway through the inbox

let queries = 0;
const db = await createDb({ onQuery: () => queries++ });
await seed(db, ROWS);

type Measure = { median: number; p95: number; queries: number };

async function measure(fn: () => Promise<unknown>): Promise<Measure> {
  for (let i = 0; i < WARMUP; i++) await fn();
  const times: number[] = [];
  let perRun = 0;
  for (let i = 0; i < RUNS; i++) {
    queries = 0;
    const start = performance.now();
    await fn();
    times.push(performance.now() - start);
    perRun = queries;
  }
  times.sort((a, b) => a - b);
  return {
    median: times[Math.floor(RUNS / 2)],
    p95: times[Math.ceil(RUNS * 0.95) - 1],
    queries: perRun,
  };
}

/** Cursor that starts the keyset page equal to OFFSET page `page`. */
async function cursorForPage(page: number, filters: { category?: string; priority?: string } = {}) {
  if (page <= 1) return undefined;
  const conditions = [sql`true`];
  if (filters.category) conditions.push(sql`t.category = ${filters.category}`);
  if (filters.priority) conditions.push(sql`t.priority = ${filters.priority}`);
  const result = await db.execute(sql`
    SELECT m.created_at, m.id FROM messages m JOIN triages t ON t.message_id = m.id
    WHERE ${sql.join(conditions, sql` AND `)}
    ORDER BY m.created_at DESC, m.id DESC OFFSET ${(page - 1) * 25 - 1} LIMIT 1`);
  const [row] = rowsOf<{ created_at: string | Date; id: number }>(result);
  return decodeCursor(encodeCursor({ createdAt: new Date(row.created_at), id: row.id }));
}

const scenarios: { name: string; legacy: Parameters<typeof listInboxLegacy>[1]; keyset: () => Promise<InboxFilters> }[] = [
  { name: "First page, no filter", legacy: { page: 1 }, keyset: async () => ({}) },
  {
    name: `Page ${DEEP_PAGE}, no filter`,
    legacy: { page: DEEP_PAGE },
    keyset: async () => ({ before: await cursorForPage(DEEP_PAGE) }),
  },
  {
    name: "Bug + urgent, first page",
    legacy: { category: "bug", priority: "urgent", page: 1 },
    keyset: async () => ({ category: "bug", priority: "urgent" }),
  },
  {
    name: "Billing, page 40",
    legacy: { category: "billing", page: 40 },
    keyset: async () => ({ category: "billing", before: await cursorForPage(40, { category: "billing" }) }),
  },
];

const INDEXES = ["messages_created_at_id_idx", "triages_category_priority_idx"];
async function dropIndexes() {
  for (const name of INDEXES) await db.execute(sql.raw(`DROP INDEX IF EXISTS ${name}`));
}
async function createIndexes() {
  await db.execute(sql.raw("CREATE INDEX messages_created_at_id_idx ON messages (created_at DESC, id DESC)"));
  await db.execute(sql.raw("CREATE INDEX triages_category_priority_idx ON triages (category, priority)"));
  await db.execute(sql.raw("ANALYZE"));
}

async function explain(statement: ReturnType<typeof sql>) {
  const result = await db.execute(sql`EXPLAIN ANALYZE ${statement}`);
  return rowsOf<{ "QUERY PLAN": string }>(result).map((r) => r["QUERY PLAN"]);
}

const deepCursor = await cursorForPage(DEEP_PAGE);
const legacySql = sql`SELECT * FROM messages ORDER BY created_at DESC LIMIT 25 OFFSET ${(DEEP_PAGE - 1) * 25}`;
const keysetSql = sql`SELECT * FROM messages m LEFT JOIN triages t ON t.message_id = m.id
  WHERE (m.created_at, m.id) < (${deepCursor!.createdAt.toISOString()}::timestamptz, ${deepCursor!.id})
  ORDER BY m.created_at DESC, m.id DESC LIMIT 26`;

// 1. State on main before the PR: no indexes, old query.
await dropIndexes();
await db.execute(sql.raw("ANALYZE"));
const rows: { name: string; before: Measure; rewrite: Measure; after: Measure }[] = [];
const keysetFilters = await Promise.all(scenarios.map((s) => s.keyset()));
const before: Measure[] = [];
for (const s of scenarios) before.push(await measure(() => listInboxLegacy(db, s.legacy)));
const rewrite: Measure[] = [];
for (const f of keysetFilters) rewrite.push(await measure(() => listInbox(db, f)));
const legacyPlan = await explain(legacySql);
const keysetPlanNoIndex = await explain(keysetSql);
const statsNoIndex = await measure(() => getStats(db));

// 2. With the indexes from migration 0002.
await createIndexes();
const after: Measure[] = [];
for (const f of keysetFilters) after.push(await measure(() => listInbox(db, f)));
const keysetPlan = await explain(keysetSql);
const statsAfter = await measure(() => getStats(db));

scenarios.forEach((s, i) => rows.push({ name: s.name, before: before[i], rewrite: rewrite[i], after: after[i] }));

const ms = (m: Measure) => `${m.median.toFixed(1)} ms`;
const speedup = (a: Measure, b: Measure) => `${(a.median / b.median).toFixed(0)}x`;
const execTime = (plan: string[]) => plan.find((l) => l.startsWith("Execution Time"))?.replace("Execution Time: ", "") ?? "?";

const report = `# Inbox query benchmark

Generated by \`npm run bench\` on ${new Date().toISOString().slice(0, 10)}.

- Data: ${ROWS.toLocaleString("en")} messages, each with a triage row (deterministic seed)
- Database: PGlite ${await pgliteVersion()} (Postgres compiled to WASM, in-process)
- Machine: ${os.cpus()[0]?.model ?? "unknown CPU"}, Node ${process.version}
- Each number is the median of ${RUNS} runs after ${WARMUP} warm-up runs

PGlite runs in the same process, so a query round trip costs microseconds. On a
networked Postgres every extra round trip also pays network latency, so the
before column (${rows[0].before.queries} queries per page) would be slower there and the gap larger.

## Time until the inbox list can render

| Scenario | Before: OFFSET + N+1 + count | Query rewrite only | Rewrite + indexes | Speed-up | Queries per load |
|---|---|---|---|---|---|
${rows
  .map((r) => `| ${r.name} | ${ms(r.before)} | ${ms(r.rewrite)} | ${ms(r.after)} | ${speedup(r.before, r.after)} | ${r.before.queries} → ${r.after.queries} |`)
  .join("\n")}

The counts moved out of the list's critical path into a single aggregate query
that streams in its own Suspense boundary: ${ms(statsNoIndex)} without indexes, ${ms(statsAfter)} with them.

## Query plans for page ${DEEP_PAGE}

Before (OFFSET, no index), execution ${execTime(legacyPlan)}:

\`\`\`
${legacyPlan.join("\n")}
\`\`\`

Keyset JOIN without the index, execution ${execTime(keysetPlanNoIndex)}:

\`\`\`
${keysetPlanNoIndex.join("\n")}
\`\`\`

Keyset JOIN with \`messages_created_at_id_idx\`, execution ${execTime(keysetPlan)}:

\`\`\`
${keysetPlan.join("\n")}
\`\`\`
`;

async function pgliteVersion() {
  const pkg = JSON.parse(readFileSync("node_modules/@electric-sql/pglite/package.json", "utf8")) as { version: string };
  return pkg.version;
}

mkdirSync("docs", { recursive: true });
writeFileSync("docs/perf-results.md", report);
console.log(report);
process.exit(0);

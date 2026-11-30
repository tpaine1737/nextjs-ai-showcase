import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { MIGRATIONS } from "./migrations";
import * as schema from "./schema";

export type Db = ReturnType<typeof drizzlePglite<typeof schema>>;

type CreateDbOptions = {
  /** Postgres connection string. When missing, PGlite is used. */
  url?: string;
  /** PGlite data directory. Omit for an in-memory database (tests, benchmarks). */
  dataDir?: string;
  /** Called for every SQL statement; the benchmark uses it to count queries. */
  onQuery?: (query: string) => void;
};

export async function createDb(options: CreateDbOptions = {}): Promise<Db> {
  const logger = options.onQuery ? { logQuery: (query: string) => options.onQuery?.(query) } : undefined;
  let db: Db;
  if (options.url) {
    const client = postgres(options.url, { max: 10 });
    // Both drivers expose the same query builder; the cast only aligns the
    // driver-specific result type so the rest of the app sees one `Db` type.
    db = drizzlePostgres(client, { schema, logger }) as unknown as Db;
  } else {
    // PGlite creates its own directory but not missing parents.
    if (options.dataDir) mkdirSync(dirname(options.dataDir), { recursive: true });
    const client = options.dataDir ? new PGlite(options.dataDir) : new PGlite();
    db = drizzlePglite(client, { schema, logger });
  }
  await migrate(db);
  return db;
}

export async function migrate(db: Db): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS _migrations (
      id text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  const result = await db.execute(sql`SELECT id FROM _migrations`);
  const applied = new Set(rowsOf<{ id: string }>(result).map((row) => row.id));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    await db.transaction(async (tx) => {
      // One statement per call: the extended query protocol rejects multi-statement strings.
      for (const statement of splitStatements(migration.sql)) {
        await tx.execute(sql.raw(statement));
      }
      await tx.execute(sql`INSERT INTO _migrations (id) VALUES (${migration.id})`);
    });
  }
}

function splitStatements(script: string): string[] {
  return script
    .split(/;\s*(?:\n|$)/)
    .map((statement) => statement.trim())
    .filter(Boolean);
}

/** PGlite returns `{ rows }`, postgres-js returns the rows array itself. */
export function rowsOf<T>(result: unknown): T[] {
  if (Array.isArray(result)) return result as T[];
  return ((result as { rows?: T[] }).rows ?? []) as T[];
}

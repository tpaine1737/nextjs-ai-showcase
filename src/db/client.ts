import "server-only";
import { connection } from "next/server";
import { createDb, type Db } from "./create";

/**
 * One database handle per server process. `globalThis` keeps it alive across
 * hot reloads in development, so PGlite is not reopened on every edit.
 *
 * DATABASE_URL set   -> a real Postgres server (postgres-js driver)
 * DATABASE_URL unset -> PGlite, Postgres compiled to WASM, stored in .data/
 */
const globalForDb = globalThis as unknown as { __db?: Promise<Db> };

export async function getDb(): Promise<Db> {
  // Live data: with Cache Components on, tell Next.js this render happens per
  // request, so database reads are never baked into a prerendered shell.
  await connection();
  globalForDb.__db ??= createDb({
    url: process.env.DATABASE_URL,
    dataDir: process.env.PGLITE_DIR ?? ".data/pglite",
  });
  return globalForDb.__db;
}

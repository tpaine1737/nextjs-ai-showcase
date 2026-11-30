/**
 * Seeds the local database (PGlite in .data/, or DATABASE_URL if set).
 * Usage: npm run seed -- 2000
 */
import { createDb } from "../src/db/create";
import { seed } from "../src/lib/seed";

const count = Number(process.argv[2] ?? 2000);
const db = await createDb({
  url: process.env.DATABASE_URL,
  dataDir: process.env.PGLITE_DIR ?? ".data/pglite",
});
const started = performance.now();
const inserted = await seed(db, count);
console.log(`Seeded ${inserted} messages in ${Math.round(performance.now() - started)} ms`);
process.exit(0);

import type { Db } from "@/db/create";
import { messages, triages } from "@/db/schema";
import { generateSeedRows } from "./seed-data";

/** Inserts `count` synthetic messages with their triage rows, in batches. */
export async function seed(db: Db, count: number, seedValue = 42) {
  const rows = generateSeedRows(count, seedValue);
  const batchSize = 500;
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(messages)
        .values(
          batch.map((row) => ({
            customerName: row.customerName,
            channel: row.channel,
            body: row.body,
            createdAt: row.createdAt,
          })),
        )
        .returning({ id: messages.id });

      await tx.insert(triages).values(
        batch.map((row, i) => ({
          messageId: inserted[i].id,
          ...row.triage,
          provider: "seed",
          model: "template",
          attempts: 1,
          latencyMs: 0,
          createdAt: row.createdAt,
        })),
      );
    });
  }
  return rows.length;
}

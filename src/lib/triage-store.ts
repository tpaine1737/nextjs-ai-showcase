import { eq } from "drizzle-orm";
import type { Db } from "@/db/create";
import { messages, triages } from "@/db/schema";
import type { TriageInput } from "./ai/types";
import type { TriageResult } from "./ai";

export async function findMessageIdByKey(db: Pick<Db, "select">, key: string): Promise<number | null> {
  const [row] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.idempotencyKey, key));
  return row?.id ?? null;
}

/**
 * Saves the message and its validated triage in one transaction. A repeated
 * idempotency key returns the first message instead of inserting a copy.
 */
export async function saveTriagedMessage(
  db: Db,
  input: TriageInput & { idempotencyKey?: string },
  result: TriageResult,
): Promise<number> {
  return db.transaction(async (tx) => {
    const [message] = await tx
      .insert(messages)
      .values({
        customerName: input.customerName,
        channel: input.channel,
        body: input.body,
        idempotencyKey: input.idempotencyKey,
      })
      .onConflictDoNothing({ target: messages.idempotencyKey })
      .returning({ id: messages.id });

    if (!message) {
      const existing = input.idempotencyKey ? await findMessageIdByKey(tx, input.idempotencyKey) : null;
      if (existing === null) throw new Error("Insert skipped without an existing row");
      return existing;
    }

    await tx.insert(triages).values({
      messageId: message.id,
      category: result.triage.category,
      priority: result.triage.priority,
      sentiment: result.triage.sentiment,
      summary: result.triage.summary,
      suggestedReply: result.triage.suggested_reply,
      entities: result.triage.entities,
      provider: result.meta.provider,
      model: result.meta.model,
      attempts: result.meta.attempts,
      latencyMs: result.meta.latencyMs,
    });
    return message.id;
  });
}

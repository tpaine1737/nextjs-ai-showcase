import { z } from "zod";
import type { Db } from "@/db/create";
import { CHANNELS } from "@/db/schema";
import { runTriage, userMessage, type TriageProvider } from "./ai";
import { runPool } from "./concurrency";
import { saveTriagedMessage } from "./triage-store";
import type { BatchEvent } from "./batch-events";

export { readEvents, type BatchEvent } from "./batch-events";

export const MAX_BATCH_ITEMS = 100;

export const BatchRequestSchema = z.object({
  items: z
    .array(
      z.object({
        customerName: z.string().trim().min(1).max(80),
        channel: z.enum(CHANNELS),
        body: z.string().trim().min(10).max(4000),
      }),
    )
    .min(1)
    .max(MAX_BATCH_ITEMS),
  concurrency: z.number().int().min(1).max(8).default(4),
});

export type BatchRequest = z.infer<typeof BatchRequestSchema>;

type StreamOptions = {
  db: Db;
  request: BatchRequest;
  signal: AbortSignal;
  provider?: TriageProvider;
  onFinish?: () => void;
};

/**
 * Triage many messages with bounded concurrency and report each step as it
 * happens. Closing the connection aborts `signal`, which stops scheduling
 * new items and cancels the model calls in flight.
 */
export function streamBatch({ db, request, signal, provider, onFinish }: StreamOptions): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();

  return new ReadableStream({
    async start(controller) {
      const started = performance.now();
      let succeeded = 0;
      let failed = 0;
      const send = (event: BatchEvent) => {
        if (signal.aborted) return;
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      send({ type: "start", total: request.items.length, concurrency: request.concurrency });

      await runPool(
        request.items,
        request.concurrency,
        async (item, index) => {
          send({ type: "running", index });
          try {
            const result = await runTriage(item, { provider, signal });
            const id = await saveTriagedMessage(db, item, result);
            succeeded++;
            send({
              type: "done",
              index,
              id,
              category: result.triage.category,
              priority: result.triage.priority,
              summary: result.triage.summary,
              attempts: result.meta.attempts,
              latencyMs: result.meta.latencyMs,
            });
          } catch (error) {
            failed++;
            send({ type: "failed", index, error: userMessage(error) });
          }
        },
        signal,
      );

      onFinish?.();
      send({
        type: "end",
        succeeded,
        failed,
        cancelled: signal.aborted,
        elapsedMs: Math.round(performance.now() - started),
      });
      if (!signal.aborted) controller.close();
    },
  });
}

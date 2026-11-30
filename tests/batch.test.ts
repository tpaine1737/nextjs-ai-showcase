import { beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/db/create";
import { createMockProvider, createScriptedProvider, heuristicTriage } from "@/lib/ai/providers/mock";
import { TriageError } from "@/lib/ai";
import { BatchRequestSchema, readEvents, streamBatch, type BatchEvent } from "@/lib/batch";
import { runPool } from "@/lib/concurrency";
import { listInbox } from "@/lib/inbox";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function rawRequest(count: number, concurrency = 3) {
  return {
    concurrency,
    items: Array.from({ length: count }, (_, i) => ({
      customerName: `Customer ${i}`,
      channel: "form",
      body: i % 2 ? `I was charged twice for order #${1000 + i}, please refund.` : "The export button does nothing since yesterday.",
    })),
  };
}

function request(count: number, concurrency = 3) {
  return BatchRequestSchema.parse(rawRequest(count, concurrency));
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events: BatchEvent[] = [];
  for await (const event of readEvents(stream)) events.push(event);
  return events;
}

describe("runPool", () => {
  it("never runs more than the limit at once and visits every item", async () => {
    let active = 0;
    let peak = 0;
    const seen: number[] = [];
    await runPool(Array.from({ length: 20 }, (_, i) => i), 4, async (item) => {
      active++;
      peak = Math.max(peak, active);
      await sleep(5);
      seen.push(item);
      active--;
    });
    expect(peak).toBe(4);
    expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });

  it("starts nothing new after abort", async () => {
    const controller = new AbortController();
    let started = 0;
    await runPool(Array.from({ length: 50 }, (_, i) => i), 2, async () => {
      started++;
      if (started === 3) controller.abort();
      await sleep(2);
    }, controller.signal);
    expect(started).toBeLessThan(6);
  });
});

describe("streamBatch", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createDb();
  });

  it("streams start, per-item events and an end summary, and saves every result", async () => {
    const events = await collect(
      streamBatch({ db, request: request(6), signal: new AbortController().signal, provider: createMockProvider({ latencyMs: 10 }) }),
    );

    expect(events[0]).toEqual({ type: "start", total: 6, concurrency: 3 });
    expect(events.filter((e) => e.type === "running")).toHaveLength(6);
    expect(events.filter((e) => e.type === "done")).toHaveLength(6);
    expect(events.at(-1)).toMatchObject({ type: "end", succeeded: 6, failed: 0, cancelled: false });

    const inbox = await listInbox(db, { page: 1 });
    expect(inbox.total).toBe(6);
  });

  it("reports a failed item without stopping the others", async () => {
    const provider = createScriptedProvider([
      async ({ input }) => {
        if (input.customerName === "Customer 2") throw new TriageError("rate_limited", "429");
        return { output: heuristicTriage(input.body), model: "m" };
      },
    ]);
    const events = await collect(streamBatch({ db, request: request(4, 1), signal: new AbortController().signal, provider }));

    expect(events.find((e) => e.type === "failed")).toMatchObject({ index: 2, error: expect.stringMatching(/Too many requests/) });
    expect(events.at(-1)).toMatchObject({ type: "end", succeeded: 3, failed: 1 });
  });

  it("stops scheduling and cancels in-flight calls when the client disconnects", async () => {
    const controller = new AbortController();
    const stream = streamBatch({ db, request: request(20, 2), signal: controller.signal, provider: createMockProvider({ latencyMs: 40 }) });
    const reader = readEvents(stream);
    let done = 0;
    for await (const event of reader) {
      if (event.type === "done" && ++done === 2) {
        controller.abort();
        break;
      }
    }
    await sleep(150);
    const inbox = await listInbox(db, { page: 1 });
    expect(inbox.total).toBeLessThan(6);
  });

  it("rejects an empty or oversized batch", () => {
    expect(BatchRequestSchema.safeParse({ items: [] }).success).toBe(false);
    expect(BatchRequestSchema.safeParse(rawRequest(101)).success).toBe(false);
  });
});

import type { Category, Priority } from "@/db/schema";

/** One JSON object per line (NDJSON), in the order things happen. */
export type BatchEvent =
  | { type: "start"; total: number; concurrency: number }
  | { type: "running"; index: number }
  | {
      type: "done";
      index: number;
      id: number;
      category: Category;
      priority: Priority;
      summary: string;
      attempts: number;
      latencyMs: number;
    }
  | { type: "failed"; index: number; error: string }
  | { type: "end"; succeeded: number; failed: number; cancelled: boolean; elapsedMs: number };

/** Parses an NDJSON stream into events. Used by the client and the tests. */
export async function* readEvents(stream: ReadableStream<Uint8Array>): AsyncGenerator<BatchEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line) as BatchEvent;
    }
  }
  if (buffer.trim()) yield JSON.parse(buffer) as BatchEvent;
}

import type Anthropic from "@anthropic-ai/sdk";
import type OpenAI from "openai";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "@/db/create";
import { runTriage, TriageError } from "@/lib/ai";
import { createAnthropicProvider } from "@/lib/ai/providers/anthropic";
import { createMockProvider, createScriptedProvider, heuristicTriage } from "@/lib/ai/providers/mock";
import { createOpenAIProvider } from "@/lib/ai/providers/openai";
import { validateTriage, type TriageOutput } from "@/lib/ai/schema";
import { saveTriagedMessage } from "@/lib/triage-store";
import { getMessage } from "@/lib/inbox";

const input = {
  customerName: "Maya Cohen",
  channel: "email" as const,
  body: "I was charged twice for order #48213 ($49). Please refund the duplicate.",
};

const valid: TriageOutput = {
  category: "billing",
  priority: "high",
  sentiment: "negative",
  summary: "Customer was charged twice and wants a refund.",
  suggested_reply: "Sorry about that. I am checking the duplicate charge now and will follow up.",
  entities: [
    { type: "order_id", value: "#48213" },
    { type: "amount", value: "$49" },
  ],
};

describe("validateTriage", () => {
  it("accepts a well-formed answer", () => {
    expect(validateTriage(valid, input.body).success).toBe(true);
  });

  it("rejects ids that are not in the message (invented data)", () => {
    const result = validateTriage(
      { ...valid, entities: [{ type: "order_id", value: "#99999" }] },
      input.body,
    );
    expect(result.success).toBe(false);
    if (!result.success) expect(result.issues[0]).toMatch(/does not appear in the message/);
  });

  it("rejects unknown enum values and missing fields", () => {
    expect(validateTriage({ ...valid, category: "refunds" }, input.body).success).toBe(false);
    expect(validateTriage({ category: "billing" }, input.body).success).toBe(false);
    expect(validateTriage(undefined, input.body).success).toBe(false);
  });
});

describe("runTriage", () => {
  it("returns the first valid answer with metadata", async () => {
    const provider = createScriptedProvider([{ output: valid, model: "test-model" }]);
    const result = await runTriage(input, { provider });
    expect(result.triage).toEqual(valid);
    expect(result.meta).toMatchObject({ provider: "mock", model: "test-model", attempts: 1 });
  });

  it("retries once with the validation problems as feedback", async () => {
    const provider = createScriptedProvider([
      { output: { ...valid, entities: [{ type: "email", value: "made-up@example.com" }] }, model: "m" },
      { output: valid, model: "m" },
    ]);
    const result = await runTriage(input, { provider });
    expect(result.meta.attempts).toBe(2);
    expect(provider.requests[0].feedback).toBeUndefined();
    expect(provider.requests[1].feedback).toMatch(/made-up@example.com/);
  });

  it("retries an answer that was cut off", async () => {
    const provider = createScriptedProvider([
      { output: undefined, model: "m", parseError: "the answer was cut off before it was complete" },
      { output: valid, model: "m" },
    ]);
    expect((await runTriage(input, { provider })).meta.attempts).toBe(2);
  });

  it("gives up after two invalid answers", async () => {
    const provider = createScriptedProvider([{ output: { ...valid, summary: "short" }, model: "m" }]);
    await expect(runTriage(input, { provider })).rejects.toMatchObject({ code: "invalid_output" });
    expect(provider.requests).toHaveLength(2);
  });

  it("does not retry provider errors such as rate limits", async () => {
    const provider = createScriptedProvider([new TriageError("rate_limited", "429")]);
    await expect(runTriage(input, { provider })).rejects.toMatchObject({ code: "rate_limited" });
    expect(provider.requests).toHaveLength(1);
  });

  it("times out a slow provider", async () => {
    const provider = createMockProvider({ latencyMs: 2_000 });
    await expect(runTriage(input, { provider, timeoutMs: 50 })).rejects.toMatchObject({ code: "timeout" });
  });

  it("stops when the caller cancels", async () => {
    const provider = createMockProvider({ latencyMs: 2_000 });
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 20);
    await expect(runTriage(input, { provider, signal: controller.signal })).rejects.toMatchObject({ code: "cancelled" });
  });
});

describe("mock provider rules", () => {
  it("classifies and extracts from a billing message", () => {
    const result = heuristicTriage(input.body);
    expect(result.category).toBe("billing");
    expect(result.priority).toBe("high");
    expect(result.entities).toEqual([
      { type: "order_id", value: "#48213" },
      { type: "amount", value: "$49" },
    ]);
    expect(validateTriage(result, input.body).success).toBe(true);
  });

  it("marks an outage before a deadline as urgent", () => {
    expect(heuristicTriage("Dashboard is down with a 500 error, client demo in one hour!!").priority).toBe("urgent");
  });
});

describe("Anthropic provider wiring", () => {
  function fakeClient(response: Record<string, unknown>) {
    const calls: Record<string, unknown>[] = [];
    const client = {
      beta: {
        messages: {
          parse: async (params: Record<string, unknown>) => {
            calls.push(params);
            return response;
          },
        },
      },
    };
    return { client: client as unknown as Anthropic, calls };
  }

  it("sends the schema, effort and fallbacks, and returns parsed_output", async () => {
    const { client, calls } = fakeClient({ stop_reason: "end_turn", parsed_output: valid, model: "claude-opus-5-5" });
    const provider = createAnthropicProvider({ client, model: "claude-opus-5-5" });
    const result = await provider.generate({ input, signal: new AbortController().signal });

    expect(result).toEqual({ output: valid, model: "claude-opus-5-5" });
    const params = calls[0] as {
      model: string;
      fallbacks: unknown;
      betas: string[];
      output_config: { effort: string; format: { type: string; schema: { properties: Record<string, unknown> } } };
    };
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toContain("server-side-fallback-2026-07-01");
    expect(params.output_config.effort).toBe("low");
    expect(params.output_config.format.type).toBe("json_schema");
    expect(Object.keys(params.output_config.format.schema.properties)).toEqual(
      expect.arrayContaining(["category", "priority", "entities"]),
    );
  });

  it("turns a refusal into a TriageError", async () => {
    const { client } = fakeClient({ stop_reason: "refusal", stop_details: { category: "cyber" }, parsed_output: null, model: "m" });
    const provider = createAnthropicProvider({ client });
    await expect(provider.generate({ input, signal: new AbortController().signal })).rejects.toMatchObject({ code: "refused" });
  });
});

describe("OpenAI provider wiring", () => {
  it("sends a strict json_schema and returns output_parsed", async () => {
    const calls: Record<string, unknown>[] = [];
    const client = {
      responses: {
        parse: async (params: Record<string, unknown>) => {
          calls.push(params);
          return { status: "completed", output: [], output_parsed: valid, model: "gpt-5.4-mini" };
        },
      },
    } as unknown as OpenAI;
    const provider = createOpenAIProvider({ client, model: "gpt-5.4-mini" });
    const result = await provider.generate({ input, signal: new AbortController().signal });

    expect(result).toEqual({ output: valid, model: "gpt-5.4-mini" });
    const format = (calls[0] as { text: { format: { type: string; strict: boolean; name: string } } }).text.format;
    expect(format).toMatchObject({ type: "json_schema", strict: true, name: "triage" });
  });
});

describe("saveTriagedMessage", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createDb();
  });

  it("stores the message and triage once per idempotency key", async () => {
    const result = { triage: valid, meta: { provider: "mock", model: "m", attempts: 1, latencyMs: 12 } };
    const key = "6f1c2b9e-8a3d-4c55-9d0e-2b7f1a4e9c11";
    const first = await saveTriagedMessage(db, { ...input, idempotencyKey: key }, result);
    const second = await saveTriagedMessage(db, { ...input, idempotencyKey: key }, result);
    expect(second).toBe(first);

    const saved = await getMessage(db, first);
    expect(saved?.triage?.category).toBe("billing");
    expect(saved?.triage?.entities).toEqual(valid.entities);
  });
});

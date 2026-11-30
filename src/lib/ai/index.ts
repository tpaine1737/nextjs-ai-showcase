import { createAnthropicProvider } from "./providers/anthropic";
import { createMockProvider } from "./providers/mock";
import { createOpenAIProvider } from "./providers/openai";
import { validateTriage, type TriageOutput } from "./schema";
import { TriageError, type TriageInput, type TriageProvider } from "./types";

export { TriageError, userMessage, type TriageInput, type TriageProvider } from "./types";

let cached: TriageProvider | undefined;

/**
 * AI_PROVIDER picks the provider explicitly (anthropic | openai | mock).
 * Without it: Anthropic if ANTHROPIC_API_KEY is set, then OpenAI if
 * OPENAI_API_KEY is set, otherwise the offline mock.
 */
export function getProvider(): TriageProvider {
  if (cached) return cached;
  const choice =
    process.env.AI_PROVIDER ??
    (process.env.ANTHROPIC_API_KEY ? "anthropic" : process.env.OPENAI_API_KEY ? "openai" : "mock");
  cached =
    choice === "anthropic"
      ? createAnthropicProvider()
      : choice === "openai"
        ? createOpenAIProvider()
        : createMockProvider();
  return cached;
}

export type TriageResult = {
  triage: TriageOutput;
  meta: { provider: string; model: string; attempts: number; latencyMs: number };
};

type RunOptions = {
  provider?: TriageProvider;
  /** Per attempt. The SDK's own retries for 429/5xx happen inside this window. */
  timeoutMs?: number;
  maxAttempts?: number;
  /** Cancels the whole run, e.g. when the browser disconnects. */
  signal?: AbortSignal;
};

/**
 * Runs one triage: call the model, validate the answer in code, and retry
 * once with the validation problems as feedback. Nothing unvalidated leaves
 * this function.
 */
export async function runTriage(input: TriageInput, options: RunOptions = {}): Promise<TriageResult> {
  const provider = options.provider ?? getProvider();
  const timeoutMs = options.timeoutMs ?? Number(process.env.AI_TIMEOUT_MS ?? 30_000);
  const maxAttempts = options.maxAttempts ?? 2;
  const started = performance.now();

  let feedback: string | undefined;
  let lastIssues: string[] = [];

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (options.signal) signals.push(options.signal);
    const signal = AbortSignal.any(signals);

    let issues: string[];
    let model = provider.model;
    try {
      const result = await provider.generate({ input, feedback, signal });
      model = result.model;
      if (result.parseError) {
        issues = [result.parseError];
      } else {
        const checked = validateTriage(result.output, input.body);
        if (checked.success) {
          return {
            triage: checked.data,
            meta: {
              provider: provider.name,
              model,
              attempts: attempt,
              latencyMs: Math.round(performance.now() - started),
            },
          };
        }
        issues = checked.issues;
      }
    } catch (error) {
      if (!(error instanceof TriageError) || error.code !== "invalid_output") throw error;
      issues = [error.message];
    }

    lastIssues = issues;
    feedback = issues.map((issue) => `- ${issue}`).join("\n");
  }

  throw new TriageError("invalid_output", `Answer failed validation ${maxAttempts} times: ${lastIssues.join("; ")}`);
}

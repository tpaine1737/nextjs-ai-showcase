import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { SYSTEM_PROMPT, buildUserPrompt } from "../prompt";
import { TriageOutputSchema } from "../schema";
import { TriageError, type TriageProvider } from "../types";

type Effort = "low" | "medium" | "high" | "xhigh" | "max";

type Options = {
  client?: Anthropic;
  model?: string;
  effort?: Effort;
};

/**
 * Claude via the official SDK. Structured outputs constrain decoding to the
 * Zod schema; `parse()` returns the typed object as `parsed_output`.
 *
 * Server-side fallbacks are on: if the model declines on a safety
 * classifier, the API re-runs the request on a fallback model in the same call.
 */
export function createAnthropicProvider(options: Options = {}): TriageProvider {
  const client = options.client ?? new Anthropic({ maxRetries: 2 });
  const model = options.model ?? process.env.ANTHROPIC_MODEL ?? "claude-opus-5-5";
  // Triage is a short classification + extraction task; low effort keeps
  // latency and cost down. Raise it with ANTHROPIC_EFFORT if quality needs it.
  const effort = options.effort ?? (process.env.ANTHROPIC_EFFORT as Effort | undefined) ?? "low";

  return {
    name: "anthropic",
    model,
    async generate({ input, feedback, signal }) {
      try {
        const response = await client.beta.messages.parse(
          {
            model,
            max_tokens: 8000,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            system: SYSTEM_PROMPT,
            messages: [{ role: "user", content: buildUserPrompt(input, feedback) }],
            output_config: {
              effort,
              format: betaZodOutputFormat(TriageOutputSchema),
            },
          },
          { signal },
        );

        if (response.stop_reason === "refusal") {
          throw new TriageError("refused", `Claude declined (${response.stop_details?.category ?? "no category"})`);
        }
        if (response.stop_reason === "max_tokens") {
          return { output: undefined, model: response.model, parseError: "the answer was cut off before it was complete" };
        }
        return { output: response.parsed_output, model: response.model };
      } catch (error) {
        throw mapError(error, signal, model);
      }
    },
  };
}

function mapError(error: unknown, signal: AbortSignal, model: string): unknown {
  if (error instanceof TriageError) return error;
  if (error instanceof Anthropic.APIUserAbortError || signal.aborted) {
    return isTimeout(signal)
      ? new TriageError("timeout", "Claude did not answer in time", { cause: error })
      : new TriageError("cancelled", "Request was cancelled", { cause: error });
  }
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return new TriageError("auth", "Anthropic rejected the credentials", { cause: error });
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new TriageError("rate_limited", "Anthropic rate limit", { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionError || error instanceof Anthropic.InternalServerError) {
    return new TriageError("unavailable", "Anthropic API unavailable", { cause: error });
  }
  if (error instanceof Anthropic.APIError) {
    return new TriageError("unavailable", `Anthropic API error ${error.status} for ${model}`, { cause: error });
  }
  if (error instanceof Anthropic.AnthropicError) {
    // Raised by parse() when the text does not match the schema. Treated as
    // an invalid answer so the caller can retry with feedback.
    return new TriageError("invalid_output", error.message, { cause: error });
  }
  return error;
}

export function isTimeout(signal: AbortSignal) {
  return signal.reason instanceof DOMException && signal.reason.name === "TimeoutError";
}

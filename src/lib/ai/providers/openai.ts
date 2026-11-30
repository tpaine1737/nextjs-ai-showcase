import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import { SYSTEM_PROMPT, buildUserPrompt } from "../prompt";
import { TriageOutputSchema } from "../schema";
import { TriageError, type TriageProvider } from "../types";
import { isTimeout } from "./anthropic";

type Options = {
  client?: OpenAI;
  model?: string;
};

/**
 * OpenAI via the official SDK and the Responses API. `zodTextFormat` sends
 * the same Zod schema as a strict json_schema; `output_parsed` is the result.
 */
export function createOpenAIProvider(options: Options = {}): TriageProvider {
  const client = options.client ?? new OpenAI({ maxRetries: 2 });
  const model = options.model ?? process.env.OPENAI_MODEL ?? "gpt-5.4-mini";

  return {
    name: "openai",
    model,
    async generate({ input, feedback, signal }) {
      try {
        const response = await client.responses.parse(
          {
            model,
            instructions: SYSTEM_PROMPT,
            input: buildUserPrompt(input, feedback),
            text: { format: zodTextFormat(TriageOutputSchema, "triage") },
          },
          { signal },
        );

        const refused = response.output.some(
          (item) => item.type === "message" && item.content.some((part) => part.type === "refusal"),
        );
        if (refused) throw new TriageError("refused", "OpenAI model declined");
        if (response.status === "incomplete") {
          return { output: undefined, model: response.model, parseError: "the answer was cut off before it was complete" };
        }
        return { output: response.output_parsed, model: response.model };
      } catch (error) {
        throw mapError(error, signal);
      }
    },
  };
}

function mapError(error: unknown, signal: AbortSignal): unknown {
  if (error instanceof TriageError) return error;
  if (error instanceof OpenAI.APIUserAbortError || signal.aborted) {
    return isTimeout(signal)
      ? new TriageError("timeout", "OpenAI did not answer in time", { cause: error })
      : new TriageError("cancelled", "Request was cancelled", { cause: error });
  }
  if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
    return new TriageError("auth", "OpenAI rejected the credentials", { cause: error });
  }
  if (error instanceof OpenAI.RateLimitError) {
    return new TriageError("rate_limited", "OpenAI rate limit", { cause: error });
  }
  if (error instanceof OpenAI.APIError) {
    return new TriageError("unavailable", `OpenAI API error ${error.status ?? "network"}`, { cause: error });
  }
  if (error instanceof OpenAI.OpenAIError) {
    return new TriageError("invalid_output", error.message, { cause: error });
  }
  return error;
}

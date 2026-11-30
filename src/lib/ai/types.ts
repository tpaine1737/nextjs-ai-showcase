import type { Channel } from "@/db/schema";

export type TriageInput = {
  customerName: string;
  channel: Channel;
  body: string;
};

export type GenerateRequest = {
  input: TriageInput;
  /** Validation problems from the previous attempt, if this is a retry. */
  feedback?: string;
  signal: AbortSignal;
};

export type GenerateResult = {
  /** Parsed JSON from the model. Validated by the caller, never trusted as-is. */
  output: unknown;
  /** The model that actually answered (can differ from the requested one after a fallback). */
  model: string;
  /** Set when the answer could not be read at all (cut off, not JSON). */
  parseError?: string;
};

export interface TriageProvider {
  readonly name: "anthropic" | "openai" | "mock";
  readonly model: string;
  generate(request: GenerateRequest): Promise<GenerateResult>;
}

export type TriageErrorCode =
  | "invalid_output"
  | "refused"
  | "timeout"
  | "rate_limited"
  | "auth"
  | "unavailable"
  | "cancelled";

export class TriageError extends Error {
  constructor(
    readonly code: TriageErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "TriageError";
  }
}

/** Text that is safe to show to the person who submitted the form. */
export function userMessage(error: unknown): string {
  if (!(error instanceof TriageError)) return "Something went wrong while analyzing the message. Please try again.";
  switch (error.code) {
    case "invalid_output":
      return "The AI answer did not pass validation twice in a row, so nothing was saved. Please try again.";
    case "refused":
      return "The AI declined to analyze this message. Please rephrase it or handle it manually.";
    case "timeout":
      return "The AI took too long to answer. Please try again in a moment.";
    case "rate_limited":
      return "Too many requests right now. Please wait a few seconds and try again.";
    case "auth":
      return "The AI provider rejected the API key. Check the server configuration.";
    case "unavailable":
      return "The AI provider is unavailable right now. Please try again shortly.";
    case "cancelled":
      return "The request was cancelled.";
  }
}

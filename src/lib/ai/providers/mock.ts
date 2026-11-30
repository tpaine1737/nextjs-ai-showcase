import type { Category, Priority, Sentiment } from "@/db/schema";
import type { TriageOutput } from "../schema";
import { TriageError, type GenerateRequest, type GenerateResult, type TriageProvider } from "../types";

/**
 * Offline provider used when no API key is configured, in tests and for the
 * screenshots. Keyword rules, not a model: it exists so every UI state
 * (pending, success, validation retry, failure) can be shown and tested
 * without network access.
 */
export function createMockProvider(options: { latencyMs?: number } = {}): TriageProvider {
  const latencyMs = options.latencyMs ?? Number(process.env.MOCK_LATENCY_MS ?? 900);
  return {
    name: "mock",
    model: "keyword-rules",
    async generate({ input, signal }) {
      await sleep(latencyMs * (0.7 + Math.random() * 0.6), signal);
      return { output: heuristicTriage(input.body), model: "keyword-rules" };
    },
  };
}

/** A provider that replays fixed answers, for tests of the retry path. */
export function createScriptedProvider(
  answers: Array<GenerateResult | Error | ((request: GenerateRequest) => Promise<GenerateResult>)>,
): TriageProvider & { requests: GenerateRequest[] } {
  const requests: GenerateRequest[] = [];
  return {
    name: "mock",
    model: "scripted",
    requests,
    async generate(request) {
      requests.push(request);
      const next = answers[Math.min(requests.length - 1, answers.length - 1)];
      if (next instanceof Error) throw next;
      if (typeof next === "function") return next(request);
      return next;
    },
  };
}

const RULES: { category: Category; pattern: RegExp }[] = [
  { category: "billing", pattern: /\b(refund|charged?|invoice|billing|payment|vat|receipt|subscription)\b/i },
  { category: "bug", pattern: /\b(error|bug|crash|broken|500|does ?n[o']t work|not working|fails?|nothing happens|does nothing)\b/i },
  { category: "account", pattern: /\b(password|log ?in|locked out|account|2fa|email address|sso)\b/i },
  { category: "feature_request", pattern: /\b(feature|would be great|could you add|please add|wish|integration with)\b/i },
];

export function heuristicTriage(body: string): TriageOutput {
  const category = RULES.find((rule) => rule.pattern.test(body))?.category ?? "other";

  let priority: Priority = category === "other" || category === "feature_request" ? "low" : "medium";
  if (/\b(urgent|asap|immediately|outage|down|locked out|demo|deadline)\b|!!/i.test(body)) priority = "urgent";
  else if (category === "billing" && /\b(charged twice|double|refund)\b/i.test(body)) priority = "high";

  let sentiment: Sentiment = "neutral";
  if (/\b(love|great|thanks|thank you|awesome)\b/i.test(body)) sentiment = "positive";
  if (/\b(angry|unacceptable|terrible|frustrat\w*|twice|again|!!)\b/i.test(body) || priority === "urgent") sentiment = "negative";

  const entities: TriageOutput["entities"] = [];
  for (const match of body.matchAll(/#\d{3,}|\b(?:INV|ORD)-\d{3,}\b/g)) entities.push({ type: "order_id", value: match[0] });
  for (const match of body.matchAll(/[\w.+-]+@[\w-]+\.[\w.]+/g)) entities.push({ type: "email", value: match[0] });
  for (const match of body.matchAll(/[$€£]\s?\d+(?:[.,]\d{2})?/g)) entities.push({ type: "amount", value: match[0] });

  const firstSentence = body.split(/(?<=[.!?])\s/)[0]?.trim() ?? body;
  const summary = firstSentence.length > 200 ? `${firstSentence.slice(0, 197)}...` : firstSentence;

  return {
    category,
    priority,
    sentiment,
    summary: summary.length >= 10 ? summary : `Customer message: ${summary}`,
    suggested_reply: REPLIES[category],
    entities: entities.slice(0, 10),
  };
}

const REPLIES: Record<Category, string> = {
  billing: "Thanks for reaching out. I am checking the payment details on your account now and will get back to you with what I find.",
  bug: "Thanks for the report, and sorry for the trouble. I have passed this to our engineers and will update you as soon as I know more.",
  account: "Happy to help with your account. For security, please confirm this request from the email address on file and I will take it from there.",
  feature_request: "Thank you for the suggestion. I have shared it with our product team and added your vote.",
  other: "Thanks for your message. I will look into this and get back to you shortly.",
};

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(abortError(signal));
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(abortError(signal));
      },
      { once: true },
    );
  });
}

function abortError(signal: AbortSignal) {
  const timedOut = signal.reason instanceof DOMException && signal.reason.name === "TimeoutError";
  return timedOut
    ? new TriageError("timeout", "Mock provider timed out")
    : new TriageError("cancelled", "Request was cancelled");
}

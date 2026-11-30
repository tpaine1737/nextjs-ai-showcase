import { z } from "zod";
import { CATEGORIES, PRIORITIES, SENTIMENTS } from "@/db/schema";

export const ENTITY_TYPES = ["order_id", "email", "amount", "product", "date"] as const;

/**
 * The shape the model must return. This schema is sent to the provider
 * (Claude structured outputs / OpenAI json_schema), so it stays within what
 * both providers can enforce while decoding: objects, enums, strings, arrays.
 */
export const TriageOutputSchema = z.object({
  category: z.enum(CATEGORIES).describe("What the customer needs help with."),
  priority: z
    .enum(PRIORITIES)
    .describe("urgent = service down or a deadline within hours; high = money or access at risk; medium = needs a fix; low = question or idea."),
  sentiment: z.enum(SENTIMENTS),
  summary: z.string().describe("One sentence, at most 200 characters, written for a support agent."),
  suggested_reply: z.string().describe("A short, polite first reply to the customer. No promises about timelines or refunds being completed."),
  entities: z
    .array(
      z.object({
        type: z.enum(ENTITY_TYPES),
        value: z.string().describe("Copied exactly as it appears in the message."),
      }),
    )
    .describe("Order or invoice ids, email addresses, amounts, product areas and dates mentioned in the message."),
});

export type TriageOutput = z.infer<typeof TriageOutputSchema>;

/** Entity types whose value must appear verbatim in the message. */
const VERBATIM: ReadonlySet<string> = new Set(["order_id", "email", "amount"]);

/**
 * Rules the decoder cannot enforce, checked in code after every response:
 * lengths, and that ids / emails / amounts were copied from the message
 * rather than invented.
 */
export function triageRules(messageBody: string) {
  const haystack = messageBody.toLowerCase();
  return TriageOutputSchema.superRefine((value, ctx) => {
    if (value.summary.trim().length < 10 || value.summary.length > 240) {
      ctx.addIssue({ code: "custom", path: ["summary"], message: "summary must be 10 to 240 characters" });
    }
    if (value.suggested_reply.trim().length < 20 || value.suggested_reply.length > 1000) {
      ctx.addIssue({ code: "custom", path: ["suggested_reply"], message: "suggested_reply must be 20 to 1000 characters" });
    }
    if (value.entities.length > 10) {
      ctx.addIssue({ code: "custom", path: ["entities"], message: "at most 10 entities" });
    }
    value.entities.forEach((entity, i) => {
      if (VERBATIM.has(entity.type) && !haystack.includes(entity.value.toLowerCase())) {
        ctx.addIssue({
          code: "custom",
          path: ["entities", i, "value"],
          message: `${entity.type} "${entity.value}" does not appear in the message`,
        });
      }
    });
  });
}

export type ValidationResult =
  | { success: true; data: TriageOutput }
  | { success: false; issues: string[] };

export function validateTriage(output: unknown, messageBody: string): ValidationResult {
  const result = triageRules(messageBody).safeParse(output);
  if (result.success) return { success: true, data: result.data };
  return {
    success: false,
    issues: result.error.issues.map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    }),
  };
}

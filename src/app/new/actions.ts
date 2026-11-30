"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db/client";
import { CHANNELS } from "@/db/schema";
import { runTriage, userMessage } from "@/lib/ai";
import { findMessageIdByKey, saveTriagedMessage } from "@/lib/triage-store";

const InputSchema = z.object({
  customerName: z.string().trim().min(1, "Enter the customer's name.").max(80, "Keep the name under 80 characters."),
  channel: z.enum(CHANNELS, "Pick a channel."),
  body: z
    .string()
    .trim()
    .min(10, "The message needs at least 10 characters.")
    .max(4000, "Messages over 4,000 characters are not supported in this demo."),
  idempotencyKey: z.uuid(),
});

type Fields = "customerName" | "channel" | "body";

export type FormState = {
  status: "idle" | "error";
  message?: string;
  fieldErrors?: Partial<Record<Fields, string>>;
  values?: Partial<Record<Fields, string>>;
};

export async function submitMessage(_previous: FormState, formData: FormData): Promise<FormState> {
  const raw = {
    customerName: String(formData.get("customerName") ?? ""),
    channel: String(formData.get("channel") ?? ""),
    body: String(formData.get("body") ?? ""),
    idempotencyKey: String(formData.get("idempotencyKey") ?? ""),
  };
  const values = { customerName: raw.customerName, channel: raw.channel, body: raw.body };

  const parsed = InputSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: FormState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0];
      if (field === "customerName" || field === "channel" || field === "body") fieldErrors[field] ??= issue.message;
    }
    return {
      status: "error",
      message: Object.keys(fieldErrors).length ? "Please fix the highlighted fields." : "The form expired. Reload the page and try again.",
      fieldErrors,
      values,
    };
  }

  const db = await getDb();

  // A double submit with the same key lands on the message the first one created.
  const existing = await findMessageIdByKey(db, parsed.data.idempotencyKey);
  if (existing !== null) redirect(`/m/${existing}`);

  let id: number;
  try {
    const result = await runTriage(parsed.data);
    id = await saveTriagedMessage(db, parsed.data, result);
  } catch (error) {
    console.error("[triage] failed", error);
    return { status: "error", message: userMessage(error), values };
  }

  revalidatePath("/");
  redirect(`/m/${id}`);
}

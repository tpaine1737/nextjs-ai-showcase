"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { submitMessage, type FormState } from "./actions";

const EXAMPLES = [
  {
    label: "Double charge",
    customerName: "Maya Cohen",
    channel: "email",
    body: "Hi, I was charged twice for order #48213 this morning ($49 each). Please refund the duplicate payment, this is the second time it happened.",
  },
  {
    label: "Outage before a demo",
    customerName: "Lukas Berzins",
    channel: "chat",
    body: "Our whole team gets a 500 error on the dashboard since 10:00. We have a client demo at 14:00, please help ASAP!!",
  },
  {
    label: "Feature idea",
    customerName: "Sofia Rossi",
    channel: "form",
    body: "Love the product. Would be great if reports could be emailed every Monday morning to the whole team.",
  },
];

const initialState: FormState = { status: "idle" };

export function TriageForm() {
  const [state, formAction, pending] = useActionState(submitMessage, initialState);
  const [values, setValues] = useState({ customerName: "", channel: "email", body: "" });
  const keyRef = useRef<HTMLInputElement>(null);

  // One idempotency key per form instance, created in the browser after
  // hydration so server and client markup match.
  useEffect(() => {
    if (keyRef.current && !keyRef.current.value) keyRef.current.value = crypto.randomUUID();
  }, []);

  // After a failed submit, keep what the user typed (adjusting state during
  // render when the action result changes, instead of in an effect).
  const [seenState, setSeenState] = useState(state);
  if (state !== seenState) {
    setSeenState(state);
    if (state.values) setValues((current) => ({ ...current, ...state.values }));
  }

  const errors = state.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-5" noValidate>
      <input ref={keyRef} type="hidden" name="idempotencyKey" />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-zinc-500">Try an example:</span>
        {EXAMPLES.map((example) => (
          <button
            key={example.label}
            type="button"
            disabled={pending}
            onClick={() => setValues({ customerName: example.customerName, channel: example.channel, body: example.body })}
            className="rounded-full px-3 py-1 ring-1 ring-inset ring-zinc-300 hover:bg-zinc-100 disabled:opacity-50 dark:ring-zinc-700 dark:hover:bg-zinc-900"
          >
            {example.label}
          </button>
        ))}
      </div>

      <fieldset disabled={pending} className="space-y-5 disabled:opacity-70">
        <div className="grid gap-5 sm:grid-cols-[1fr_12rem]">
          <Field label="Customer" error={errors.customerName} htmlFor="customerName">
            <input
              id="customerName"
              name="customerName"
              value={values.customerName}
              onChange={(e) => setValues({ ...values, customerName: e.target.value })}
              aria-invalid={Boolean(errors.customerName)}
              className="w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
          </Field>
          <Field label="Channel" error={errors.channel} htmlFor="channel">
            <select
              id="channel"
              name="channel"
              value={values.channel}
              onChange={(e) => setValues({ ...values, channel: e.target.value })}
              className="w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            >
              <option value="email">Email</option>
              <option value="chat">Chat</option>
              <option value="form">Contact form</option>
            </select>
          </Field>
        </div>

        <Field label="Message" error={errors.body} htmlFor="body">
          <textarea
            id="body"
            name="body"
            rows={7}
            value={values.body}
            onChange={(e) => setValues({ ...values, body: e.target.value })}
            aria-invalid={Boolean(errors.body)}
            placeholder="Paste the customer's message here"
            className="w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm leading-6 dark:border-zinc-700"
          />
        </Field>
      </fieldset>

      {state.status === "error" && state.message && (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100">
          {state.message}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:cursor-wait disabled:bg-zinc-600 dark:bg-zinc-100 dark:text-zinc-900"
        >
          {pending && <Spinner />}
          {pending ? "Analyzing message…" : "Analyze and save"}
        </button>
        <p aria-live="polite" className="text-sm text-zinc-500">
          {pending ? "Calling the model and validating its answer. This usually takes a few seconds." : ""}
        </p>
      </div>
    </form>
  );
}

function Field({ label, error, htmlFor, children }: { label: string; error?: string; htmlFor: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error && <p className="text-xs text-rose-700 dark:text-rose-300">{error}</p>}
    </div>
  );
}

function Spinner() {
  return (
    <svg className="size-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="4" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

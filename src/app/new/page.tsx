import { TriageForm } from "./triage-form";

export const metadata = { title: "New message · Inbox Triage" };

export default function NewMessagePage() {
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">New message</h1>
        <p className="mt-1 text-sm text-zinc-500">
          The message goes to Claude or OpenAI with a JSON schema. The answer is validated in code before it is saved;
          an invalid answer is retried once with the problems as feedback.
        </p>
      </div>
      <TriageForm />
    </div>
  );
}

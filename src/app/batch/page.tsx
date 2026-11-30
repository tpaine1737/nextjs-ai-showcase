import { BatchRunner } from "./batch-runner";

export const metadata = { title: "Batch · Inbox Triage" };

export default function BatchPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Batch triage</h1>
        <p className="mt-1 text-sm text-zinc-500">
          A route handler streams one JSON line per event while a small pool runs the AI calls in parallel. Results show up
          as they finish; Cancel closes the connection and the server stops the work still in flight.
        </p>
      </div>
      <BatchRunner />
    </div>
  );
}

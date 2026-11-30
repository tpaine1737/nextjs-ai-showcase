"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CategoryBadge, PriorityBadge } from "@/components/badges";
import { readEvents, type BatchEvent } from "@/lib/batch-events";

const SAMPLES = [
  "I was charged twice for order #51842 this morning ($49 each). Please refund one of them.",
  "The export button on the reports page does nothing since yesterday.",
  "Our whole team gets a 500 error on the dashboard, client demo in one hour!!",
  "Would be great if reports could be emailed every Monday morning.",
  "Please change my login email to finance@acme.io, the old address no longer exists.",
  "Invoice INV-20931 shows our old VAT number. Can you reissue it?",
  "Do you have an office in Berlin? We might visit next month.",
  "I am locked out after enabling 2FA and the backup codes do not work.",
  "Love the new dashboard, thank you! Could you add a dark mode?",
  "Payment failed with my company card even though it works everywhere else.",
  "The CSV import crashes on files bigger than 5 MB.",
  "Can we get an integration with HubSpot? We would pay for it.",
];

type Row = {
  body: string;
  status: "queued" | "running" | "done" | "failed";
  result?: Extract<BatchEvent, { type: "done" }>;
  error?: string;
};

export function BatchRunner() {
  const [text, setText] = useState("");
  const [concurrency, setConcurrency] = useState(4);
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<Extract<BatchEvent, { type: "end" }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  const messages = text
    .split(/\n\s*\n|\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 10);

  const finished = rows.filter((r) => r.status === "done" || r.status === "failed").length;

  async function start() {
    const controller = new AbortController();
    controllerRef.current = controller;
    setRunning(true);
    setSummary(null);
    setError(null);
    setRows(messages.map((body) => ({ body, status: "queued" })));

    const update = (index: number, patch: Partial<Row>) =>
      setRows((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)));

    try {
      const response = await fetch("/api/batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          concurrency,
          items: messages.map((body, i) => ({ customerName: `Batch customer ${i + 1}`, channel: "form", body })),
        }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const detail = (await response.json().catch(() => null)) as { issues?: string[] } | null;
        throw new Error(detail?.issues?.join("; ") ?? `Request failed with ${response.status}`);
      }

      for await (const event of readEvents(response.body)) {
        if (event.type === "running") update(event.index, { status: "running" });
        else if (event.type === "done") update(event.index, { status: "done", result: event });
        else if (event.type === "failed") update(event.index, { status: "failed", error: event.error });
        else if (event.type === "end") setSummary(event);
      }
    } catch (err) {
      if (controller.signal.aborted) {
        setRows((current) => current.map((row) => (row.status === "done" || row.status === "failed" ? row : { ...row, status: "failed", error: "Cancelled" })));
      } else {
        setError(err instanceof Error ? err.message : "The batch request failed.");
      }
    } finally {
      setRunning(false);
      controllerRef.current = null;
    }
  }

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="messages" className="text-sm font-medium">
            Messages, one per line
          </label>
          <button
            type="button"
            disabled={running}
            onClick={() => setText(SAMPLES.join("\n"))}
            className="text-sm text-zinc-600 underline-offset-4 hover:underline disabled:opacity-50 dark:text-zinc-400"
          >
            Load {SAMPLES.length} sample messages
          </button>
        </div>
        <textarea
          id="messages"
          rows={8}
          value={text}
          disabled={running}
          onChange={(e) => setText(e.target.value)}
          className="w-full rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-mono text-xs leading-5 disabled:opacity-70 dark:border-zinc-700"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          Parallel calls
          <select
            value={concurrency}
            disabled={running}
            onChange={(e) => setConcurrency(Number(e.target.value))}
            className="rounded-md border border-zinc-300 bg-transparent px-2 py-1 dark:border-zinc-700"
          >
            {[1, 2, 4, 8].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {running ? (
          <button
            type="button"
            onClick={() => controllerRef.current?.abort()}
            className="rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-600"
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            disabled={messages.length === 0}
            onClick={start}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Triage {messages.length || ""} message{messages.length === 1 ? "" : "s"}
          </button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100">
          {error}
        </p>
      )}

      {rows.length > 0 && (
        <div className="space-y-3">
          <div aria-live="polite" className="flex items-center justify-between text-sm">
            <span>
              {finished} of {rows.length} finished
            </span>
            {summary && (
              <span className="text-zinc-500">
                {summary.succeeded} saved, {summary.failed} failed{summary.cancelled ? ", cancelled" : ""} in {(summary.elapsedMs / 1000).toFixed(1)} s
              </span>
            )}
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800" role="progressbar" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={finished}>
            <div className="h-full bg-zinc-900 transition-[width] duration-300 dark:bg-zinc-100" style={{ width: `${(finished / rows.length) * 100}%` }} />
          </div>
          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 text-sm dark:divide-zinc-800 dark:border-zinc-800">
            {rows.map((row, i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-2">
                <StatusDot status={row.status} />
                <span className="flex-1 truncate text-zinc-600 dark:text-zinc-400">{row.body}</span>
                {row.result && (
                  <Link href={`/m/${row.result.id}`} className="flex shrink-0 items-center gap-2">
                    <CategoryBadge category={row.result.category} />
                    <PriorityBadge priority={row.result.priority} />
                  </Link>
                )}
                {row.error && <span className="shrink-0 text-xs text-rose-700 dark:text-rose-300">{row.error}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function StatusDot({ status }: { status: Row["status"] }) {
  const style = {
    queued: "bg-zinc-300 dark:bg-zinc-700",
    running: "bg-sky-500 animate-pulse",
    done: "bg-emerald-500",
    failed: "bg-rose-500",
  }[status];
  return <span title={status} aria-label={status} className={`size-2.5 shrink-0 rounded-full ${style}`} />;
}

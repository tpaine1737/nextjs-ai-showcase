import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { CategoryBadge, PriorityBadge, SentimentBadge } from "@/components/badges";
import { formatDate } from "@/lib/format";
import { getMessage } from "@/lib/inbox";

export default async function MessagePage({ params }: PageProps<"/m/[id]">) {
  const { id } = await params;
  const messageId = Number(id);
  if (!Number.isInteger(messageId) || messageId < 1) notFound();

  const db = await getDb();
  const item = await getMessage(db, messageId);
  if (!item) notFound();
  const triage = item.triage;

  return (
    <div className="space-y-6">
      <Link href="/" className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
        ← Inbox
      </Link>

      <section className="rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="text-lg font-semibold">{item.customerName}</h1>
          <p className="text-xs text-zinc-500">
            {item.channel} · {formatDate(item.createdAt)}
          </p>
        </div>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{item.body}</p>
      </section>

      {triage ? (
        <section className="space-y-4 rounded-lg border border-zinc-200 p-5 dark:border-zinc-800" aria-label="AI triage result">
          <div className="flex flex-wrap items-center gap-2">
            <CategoryBadge category={triage.category} />
            <PriorityBadge priority={triage.priority} />
            <SentimentBadge sentiment={triage.sentiment} />
          </div>
          <div>
            <h2 className="text-xs font-medium uppercase tracking-wide text-zinc-500">Summary</h2>
            <p className="mt-1 text-sm">{triage.summary}</p>
          </div>
          <div>
            <h2 className="text-xs font-medium uppercase tracking-wide text-zinc-500">Suggested reply</h2>
            <p className="mt-1 rounded-md bg-zinc-50 p-3 text-sm leading-6 dark:bg-zinc-900">{triage.suggestedReply}</p>
          </div>
          {triage.entities.length > 0 && (
            <div>
              <h2 className="text-xs font-medium uppercase tracking-wide text-zinc-500">Extracted</h2>
              <ul className="mt-1 flex flex-wrap gap-2">
                {triage.entities.map((entity, i) => (
                  <li key={`${entity.type}-${i}`} className="rounded-md border border-zinc-200 px-2 py-1 font-mono text-xs dark:border-zinc-800">
                    <span className="text-zinc-500">{entity.type}</span> {entity.value}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-zinc-500">
            {triage.provider} · {triage.model} · {triage.attempts} attempt{triage.attempts === 1 ? "" : "s"} · {triage.latencyMs} ms
          </p>
        </section>
      ) : (
        <section className="rounded-lg border border-dashed border-zinc-300 p-5 text-sm text-zinc-500 dark:border-zinc-700">
          This message has not been triaged.
        </section>
      )}
    </div>
  );
}

import Link from "next/link";
import { Suspense } from "react";
import { getDb } from "@/db/client";
import { CATEGORIES, PRIORITIES } from "@/db/schema";
import { CategoryBadge, PriorityBadge, categoryLabel } from "@/components/badges";
import { StatsSkeleton } from "@/components/skeleton";
import { formatDate, truncate } from "@/lib/format";
import { getStats, listInbox, parseFilters, type InboxFilters } from "@/lib/inbox";

type LinkState = { category?: string; priority?: string; before?: string; after?: string };

function href(state: LinkState) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(state)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

export default async function InboxPage({ searchParams }: PageProps<"/">) {
  const filters = parseFilters(await searchParams);
  const base = { category: filters.category, priority: filters.priority };

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Inbox</h1>
        <Link href="/new" className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900">
          New message
        </Link>
      </div>

      {/* Counts stream in separately; the list below does not wait for them. */}
      <Suspense fallback={<StatsSkeleton />}>
        <Stats filters={filters} />
      </Suspense>

      <div className="flex flex-wrap gap-2 text-sm">
        <FilterLink href={href({ ...base, category: undefined })} active={!filters.category}>
          All categories
        </FilterLink>
        {CATEGORIES.map((c) => (
          <FilterLink key={c} href={href({ ...base, category: c })} active={filters.category === c}>
            {categoryLabel(c)}
          </FilterLink>
        ))}
        <span className="mx-1 border-l border-zinc-200 dark:border-zinc-800" />
        <FilterLink href={href({ ...base, priority: undefined })} active={!filters.priority}>
          Any priority
        </FilterLink>
        {PRIORITIES.map((p) => (
          <FilterLink key={p} href={href({ ...base, priority: p })} active={filters.priority === p}>
            {p}
          </FilterLink>
        ))}
      </div>

      <MessageList filters={filters} />
    </div>
  );
}

async function MessageList({ filters }: { filters: InboxFilters }) {
  const db = await getDb();
  const inbox = await listInbox(db, filters);
  const base = { category: filters.category, priority: filters.priority };

  if (inbox.items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
        <p className="font-medium">No messages here yet</p>
        <p className="mt-1 text-sm text-zinc-500">
          Paste a customer message on the New message page, or run <code className="font-mono">npm run seed</code>.
        </p>
      </div>
    );
  }

  return (
    <>
      <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
        {inbox.items.map((item) => (
          <li key={item.id}>
            <Link href={`/m/${item.id}`} className="flex flex-col gap-1 px-4 py-3 hover:bg-zinc-50 sm:flex-row sm:items-center sm:gap-4 dark:hover:bg-zinc-900">
              <span className="w-36 shrink-0 text-sm font-medium">{item.customerName}</span>
              <span className="flex-1 text-sm text-zinc-600 dark:text-zinc-400">{truncate(item.triage?.summary ?? item.body, 90)}</span>
              <span className="flex shrink-0 items-center gap-2">
                {item.triage && <CategoryBadge category={item.triage.category} />}
                {item.triage && <PriorityBadge priority={item.triage.priority} />}
                <span className="hidden w-40 text-right text-xs text-zinc-500 md:inline">{formatDate(item.createdAt)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <nav className="flex items-center justify-between text-sm" aria-label="Pagination">
        <span className="flex gap-4">
          {inbox.newer && (
            <>
              <Link href={href(base)} className="underline-offset-4 hover:underline">
                ⇤ Newest
              </Link>
              <Link href={href({ ...base, after: inbox.newer })} className="underline-offset-4 hover:underline">
                ← Newer
              </Link>
            </>
          )}
        </span>
        {inbox.older && (
          <Link href={href({ ...base, before: inbox.older })} className="underline-offset-4 hover:underline">
            Older →
          </Link>
        )}
      </nav>
    </>
  );
}

async function Stats({ filters }: { filters: InboxFilters }) {
  const db = await getDb();
  const stats = await getStats(db, filters);
  const filtered = Boolean(filters.category || filters.priority);
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Stat label={filtered ? "Matching" : "Triaged"} value={filtered ? stats.matching : stats.total} />
      <Stat label="Urgent" value={stats.urgent} />
      <Stat label="Bugs" value={stats.byCategory.bug} />
      <Stat label="Billing" value={stats.byCategory.billing} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <p className="text-xs uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value.toLocaleString("en")}</p>
    </div>
  );
}

function FilterLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full px-3 py-1 ring-1 ring-inset ${
        active
          ? "bg-zinc-900 text-white ring-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:ring-zinc-100"
          : "ring-zinc-300 hover:bg-zinc-100 dark:ring-zinc-700 dark:hover:bg-zinc-900"
      }`}
    >
      {children}
    </Link>
  );
}

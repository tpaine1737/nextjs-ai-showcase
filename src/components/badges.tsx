import type { Category, Priority, Sentiment } from "@/db/schema";

const CATEGORY_LABEL: Record<Category, string> = {
  billing: "Billing",
  bug: "Bug",
  feature_request: "Feature request",
  account: "Account",
  other: "Other",
};

const PRIORITY_STYLE: Record<Priority, string> = {
  low: "bg-zinc-100 text-zinc-700 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
  medium: "bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:ring-sky-800",
  high: "bg-amber-50 text-amber-800 ring-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:ring-amber-800",
  urgent: "bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:ring-rose-800",
};

const SENTIMENT_LABEL: Record<Sentiment, string> = {
  negative: "Negative",
  neutral: "Neutral",
  positive: "Positive",
};

const base = "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset";

export function categoryLabel(category: Category) {
  return CATEGORY_LABEL[category];
}

export function CategoryBadge({ category }: { category: Category }) {
  return (
    <span className={`${base} bg-white text-zinc-800 ring-zinc-300 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700`}>
      {CATEGORY_LABEL[category]}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={`${base} ${PRIORITY_STYLE[priority]}`}>{priority}</span>;
}

export function SentimentBadge({ sentiment }: { sentiment: Sentiment }) {
  return (
    <span className={`${base} bg-white text-zinc-600 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:ring-zinc-700`}>
      {SENTIMENT_LABEL[sentiment]}
    </span>
  );
}

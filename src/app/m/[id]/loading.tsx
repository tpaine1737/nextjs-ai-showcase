import { SkeletonLine } from "@/components/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading message">
      <SkeletonLine className="h-4 w-16" />
      <div className="rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
        <SkeletonLine className="h-5 w-40" />
        <SkeletonLine className="mt-4 h-4 w-full" />
        <SkeletonLine className="mt-2 h-4 w-2/3" />
      </div>
      <div className="rounded-lg border border-zinc-200 p-5 dark:border-zinc-800">
        <div className="flex gap-2">
          <SkeletonLine className="h-5 w-16 rounded-full" />
          <SkeletonLine className="h-5 w-14 rounded-full" />
        </div>
        <SkeletonLine className="mt-4 h-4 w-3/4" />
        <SkeletonLine className="mt-4 h-16 w-full" />
      </div>
    </div>
  );
}

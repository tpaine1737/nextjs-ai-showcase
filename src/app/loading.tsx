import { InboxSkeleton, SkeletonLine, StatsSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6">
      <div>
        <SkeletonLine className="h-7 w-24" />
        <SkeletonLine className="mt-2 h-4 w-36" />
      </div>
      <StatsSkeleton />
      <SkeletonLine className="h-7 w-full max-w-xl" />
      <InboxSkeleton />
    </div>
  );
}

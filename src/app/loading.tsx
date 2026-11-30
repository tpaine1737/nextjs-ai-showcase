import { InboxSkeleton, SkeletonLine, StatsSkeleton } from "@/components/skeleton";

export default function Loading() {
  return (
    <div className="space-y-6">
      <SkeletonLine className="h-8 w-24" />
      <StatsSkeleton />
      <SkeletonLine className="h-7 w-full max-w-xl" />
      <InboxSkeleton />
    </div>
  );
}

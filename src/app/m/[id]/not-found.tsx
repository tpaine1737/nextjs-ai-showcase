import Link from "next/link";

export default function NotFound() {
  return (
    <div className="rounded-lg border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
      <p className="font-medium">Message not found</p>
      <Link href="/" className="mt-2 inline-block text-sm underline underline-offset-4">
        Back to the inbox
      </Link>
    </div>
  );
}

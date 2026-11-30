import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/db/client";
import { BatchRequestSchema, streamBatch } from "@/lib/batch";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = BatchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid batch", issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) },
      { status: 400 },
    );
  }

  const db = await getDb();
  const stream = streamBatch({
    db,
    request: parsed.data,
    // Aborts when the browser closes the connection or the user cancels.
    signal: request.signal,
    onFinish: () => {
      try {
        revalidatePath("/");
      } catch (error) {
        console.warn("[batch] revalidate failed", error);
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}

import { NextResponse } from "next/server";
import { runHourly, runFullSync } from "@/lib/sync";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const url = new URL(req.url);
  const full = url.searchParams.get("full") === "true";
  try {
    const result = full ? await runFullSync() : await runHourly();
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: (e as Error).message },
      { status: 500 }
    );
  }
}

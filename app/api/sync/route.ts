import { NextResponse } from "next/server";
import { runFullSync } from "@/lib/sync";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const url = new URL(req.url);
  const news = url.searchParams.get("news") !== "false";
  const llm = url.searchParams.get("llm") !== "false";
  try {
    const result = await runFullSync({ news, llm });
    return NextResponse.json({ ok: true, result });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: (e as Error).message },
      { status: 500 }
    );
  }
}

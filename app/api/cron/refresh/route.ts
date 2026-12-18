import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { refreshAll } from "@/lib/pipeline/refresh";
import { trainAll } from "@/lib/training";
import { refreshAutopsies } from "@/lib/autopsyData";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Vercel Cron calls this with "Authorization: Bearer $CRON_SECRET".
export async function GET(req: Request) {
  if (!env.CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not configured" }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${env.CRON_SECRET}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const result = await refreshAll({ budgetMs: 240_000 });
    // Re-run autopsies of released films so their outcomes reach training. Never fails the refresh.
    let autopsies: Awaited<ReturnType<typeof refreshAutopsies>> | { error: string };
    try { autopsies = await refreshAutopsies(); } catch (e) { console.error("autopsies failed", e); autopsies = { error: "Autopsies failed" }; }
    // Retrain on yesterday's outcomes. A training failure never fails the refresh.
    let training: Awaited<ReturnType<typeof trainAll>> | { error: string };
    try { training = await trainAll(); } catch (e) { console.error("training failed", e); training = { error: "Training failed" }; }
    return NextResponse.json({ ...result, autopsies, training });
  } catch (e) {
    console.error("refresh failed", e);
    return NextResponse.json({ error: "Refresh failed" }, { status: 500 });
  }
}

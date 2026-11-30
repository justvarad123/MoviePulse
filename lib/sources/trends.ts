import googleTrends from "google-trends-api";
import { env } from "@/lib/env";

// Google has no official Trends API. This uses the unofficial endpoint, which can rate-limit
// or change shape, so every call here is best-effort: on failure the refresh carries on and
// the Pulse score re-weights without search interest.

// Trends values are relative to the highest point in each request, so a film queried alone
// always peaks at 100. Comparing it with a steady anchor term makes the index comparable
// across films: anchor average ≈ 50.
const ANCHOR = "box office";

type Client = Pick<typeof googleTrends, "interestOverTime" | "interestByRegion">;

const withTimeout = <T,>(p: Promise<T>, ms = 12_000) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error("Google Trends timed out")), ms))]);

export type TrendsResult = { index: number | null; cities: { city: string; value: number }[]; error?: string };

export async function fetchTrends(keyword: string, client: Client = googleTrends): Promise<TrendsResult> {
  if (env.TRENDS_ENABLED !== "true") return { index: null, cities: [], error: "Google Trends disabled" };
  const startTime = new Date(Date.now() - 7 * 86_400_000);
  const out: TrendsResult = { index: null, cities: [] };
  const errors: string[] = [];

  try {
    const raw = await withTimeout(client.interestOverTime({ keyword: [keyword, ANCHOR], geo: "IN", startTime }));
    const points: { value: number[] }[] = JSON.parse(raw).default.timelineData;
    if (points.length) {
      const film = avg(points.map((p) => p.value[0]));
      const anchor = avg(points.map((p) => p.value[1]));
      out.index = anchor > 0 ? Math.min(100, Math.round((film / anchor) * 50)) : film > 0 ? 100 : 0;
    }
  } catch (e) {
    errors.push(`over time: ${msg(e)}`);
  }

  try {
    const raw = await withTimeout(client.interestByRegion({ keyword, geo: "IN", resolution: "CITY", startTime }));
    const rows: { geoName: string; value: number[] }[] = JSON.parse(raw).default.geoMapData;
    out.cities = rows
      .map((r) => ({ city: r.geoName, value: r.value[0] }))
      .filter((r) => r.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  } catch (e) {
    errors.push(`by city: ${msg(e)}`);
  }

  if (errors.length) out.error = errors.join("; ");
  return out;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const msg = (e: unknown) => (e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e)).slice(0, 160);

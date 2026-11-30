import "server-only";
import { randomUUID } from "node:crypto";
import { db, schema } from "@/lib/db";
import { generateCampaignIdeas } from "@/lib/sources/claude";
import { getFilmDetail } from "@/lib/queries";
import { LANGUAGE_NAMES } from "@/lib/sources/tmdb";
import { fmtTime } from "@/lib/analytics/reaction";

/** Build a brief from the film's real data, ask Claude, and store the ideas as a new batch. */
export async function createCampaignIdeas(filmId: number, userId: string | null) {
  const d = await getFilmDetail(filmId);
  if (!d) throw new Error("Film not found");
  const h = d.history;
  const weekAgo = h.length > 7 ? h[h.length - 8] : h[0];
  const brief = {
    title: d.film.title,
    language: LANGUAGE_NAMES[d.film.language] ?? d.film.language,
    genres: d.film.genres,
    releaseDate: d.film.releaseDate,
    daysToRelease: d.daysToRelease,
    overview: d.film.overview,
    pulse: d.latest?.pulse ?? null,
    pulseTrend: d.latest && weekAgo ? `${d.latest.pulse - weekAgo.pulse >= 0 ? "+" : ""}${d.latest.pulse - weekAgo.pulse} over ${h.length > 7 ? 7 : h.length - 1} days` : "not enough history",
    views: d.latest?.trailerViews ?? null,
    sentiment: d.latest?.sentimentPos != null ? { positive: d.latest.sentimentPos, neutral: d.latest.sentimentNeu!, negative: d.latest.sentimentNeg! } : null,
    topCities: d.cities.slice(0, 6),
    moments: (d.reaction?.moments ?? []).map((m) => ({ at: fmtTime(m.atSec), label: m.label, share: m.share })),
    forecast: d.latest?.forecastLowCr != null ? { low: d.latest.forecastLowCr, high: d.latest.forecastHighCr! } : null,
  };
  const { ideas, model } = await generateCampaignIdeas(brief);
  const batchId = randomUUID();
  await db.insert(schema.campaignIdeas).values(ideas.map((i) => ({ ...i, filmId, batchId, model, createdBy: userId })));
  return ideas.length;
}

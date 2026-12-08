import "server-only";
import { and, desc, eq, lte } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { filmWithMarkets, getCampaigns, getTheatreStats, getTicketData } from "@/lib/workspace";
import { getInstagram } from "@/lib/socialAccounts";
import { igCity } from "@/lib/sources/instagram";
import { normalizeCity } from "@/lib/analytics/markets";
import { byCity, latestPerShowDay } from "@/lib/analytics/tickets";
import { baseEvidence, diagnoseCities, learnFromCampaigns, mainLanguage, type CityEvidence, type FilmContext } from "@/lib/analytics/pull";
import { addDays, daysBetween, istDay } from "@/lib/time";

const shares = (m: Map<string, number>) => {
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  return total > 0 ? new Map([...m].map(([k, v]) => [k, (v / total) * 100])) : new Map<string, number>();
};

/**
 * Gather every city-level signal MoviePulse holds for this producer and film, diagnose each
 * city, and learn channel weights from the producer's own campaign history (all films).
 */
export async function pullInputs(userId: string, filmId: number) {
  const fm = await filmWithMarkets(userId, filmId);
  if (!fm) return null;
  const today = istDay();
  const { film } = fm;

  const [ig, tickets, theatre, filmCampaigns, allCampaigns] = await Promise.all([
    getInstagram(userId, filmId), getTicketData(userId, filmId), getTheatreStats(userId, filmId), getCampaigns(userId, filmId), getCampaigns(userId),
  ]);

  // Search buzz about a week before the latest Trends day.
  const [lastTrends] = await db.select({ day: schema.cityInterest.day }).from(schema.cityInterest)
    .where(eq(schema.cityInterest.filmId, filmId)).orderBy(desc(schema.cityInterest.day)).limit(1);
  const latestDay = lastTrends?.day ?? null;
  const weekAgo = new Map<string, number>();
  if (latestDay) {
    const [old] = await db.select({ day: schema.cityInterest.day }).from(schema.cityInterest)
      .where(and(eq(schema.cityInterest.filmId, filmId), lte(schema.cityInterest.day, addDays(latestDay, -6)))).orderBy(desc(schema.cityInterest.day)).limit(1);
    if (old && daysBetween(old.day, latestDay) <= 10) {
      const rows = await db.select().from(schema.cityInterest).where(and(eq(schema.cityInterest.filmId, filmId), eq(schema.cityInterest.day, old.day)));
      for (const r of rows) weekAgo.set(normalizeCity(r.city), Math.max(weekAgo.get(normalizeCity(r.city)) ?? 0, r.value));
    }
  }

  // Instagram engaged-audience share by city.
  const igCities = new Map<string, number>();
  for (const c of ig?.latest?.cities ?? []) { const k = normalizeCity(igCity(c.city)); igCities.set(k, (igCities.get(k) ?? 0) + c.value); }
  const igShares = shares(igCities);

  // Campaign spend and link clicks targeted at each city.
  const spend = new Map<string, number>(), clicks = new Map<string, number>();
  for (const c of filmCampaigns) {
    if (!c.city) continue;
    const k = normalizeCity(c.city);
    spend.set(k, (spend.get(k) ?? 0) + c.spentLakh);
    clicks.set(k, (clicks.get(k) ?? 0) + c.clicks);
  }

  // Advance-booking share (latest advance snapshot per show day).
  const rows = tickets.rows.map((r) => ({ ...r, cinema: r.cinema ?? "" }));
  const adv = byCity(latestPerShowDay(rows, { advanceOnly: true }));
  const bookingShares = shares(new Map(adv.map((c) => [c.city, c.tickets])));

  // Shows and occupancy: latest whole-day theatre entry per city.
  const latestTheatre = new Map<string, (typeof theatre)[number]>();
  for (const t of theatre) if (t.slot === "all" && !latestTheatre.has(t.city)) latestTheatre.set(t.city, t);
  const showsShares = latestTheatre.size >= 2 ? shares(new Map([...latestTheatre].map(([k, t]) => [k, t.shows]))) : new Map<string, number>();

  // Wikipedia momentum per language.
  const langMomentum = new Map<string, number>(fm.languages.filter((l) => l.prev7d > 0).map((l) => [l.lang, ((l.views7d - l.prev7d) / l.prev7d) * 100]));

  const evidence: CityEvidence[] = baseEvidence(fm.markets, film.language).map((e) => {
    const main = mainLanguage(e.city);
    return {
      ...e,
      buzzWeekAgo: weekAgo.get(e.city) ?? null,
      igShare: igShares.size ? igShares.get(e.city) ?? 0 : null,
      clicks: spend.has(e.city) ? clicks.get(e.city) ?? 0 : null,
      spendLakh: spend.get(e.city) ?? null,
      bookingShare: bookingShares.size ? bookingShares.get(e.city) ?? 0 : null,
      showsShare: showsShares.size ? showsShares.get(e.city) ?? 0 : null,
      occupancyPct: latestTheatre.get(e.city)?.occupancyPct ?? null,
      languageMomentum: main ? langMomentum.get(main) ?? null : null,
    };
  });

  const s = fm.latest;
  const sampled = (s?.sentimentPos ?? 0) + (s?.sentimentNeu ?? 0) + (s?.sentimentNeg ?? 0);
  const context: FilmContext & { releaseDate: string | null; today: string } = {
    daysToRelease: film.releaseDate ? daysBetween(today, film.releaseDate) : null,
    genres: film.genres, language: film.language, panIndia: fm.panIndia,
    sentimentPositive: s && sampled > 0 ? (s.sentimentPos ?? 0) / sampled : null,
    releaseDate: film.releaseDate, today,
  };

  const learned = learnFromCampaigns(allCampaigns.map((c) => ({ channel: c.channel, spentLakh: c.spentLakh, bookings: c.bookings, clicks: c.clicks })));
  const diagnosed = diagnoseCities(evidence, context);
  const sources = {
    trends: fm.cities.length > 0, trendHistory: weekAgo.size > 0, instagram: igShares.size > 0, campaigns: spend.size > 0,
    tickets: bookingShares.size > 0, theatres: latestTheatre.size > 0, wikipedia: langMomentum.size > 0,
  };
  return { fm, context, evidence, diagnosed, learned, sources, campaignsTotal: allCampaigns.filter((c) => c.spentLakh > 0).length };
}

// ---- City briefs (Claude) ----------------------------------------------------------------------

export const CityBrief = z.object({
  angle: z.string().max(400),
  hooks: z.array(z.object({ line: z.string().max(160), language: z.string().max(40), where: z.string().max(120) })).min(1).max(5),
  creatorBrief: z.string().max(800),
  offer: z.string().max(400),
  avoid: z.array(z.string().max(160)).max(4),
});
export type CityBriefT = z.infer<typeof CityBrief>;

/** Latest brief per city for this producer and film. */
export async function latestCityBriefs(userId: string, filmId: number) {
  const { aiOutputs } = schema;
  const rows = await db.select().from(aiOutputs).where(and(eq(aiOutputs.userId, userId), eq(aiOutputs.filmId, filmId), eq(aiOutputs.kind, "city_brief")));
  const out = new Map<string, CityBriefT>();
  for (const r of rows.sort((a, b) => +b.createdAt - +a.createdAt)) {
    const city = String((r.inputs as { city?: string }).city ?? "");
    if (city && !out.has(city)) { const parsed = CityBrief.safeParse(r.content); if (parsed.success) out.set(city, parsed.data); }
  }
  return out;
}

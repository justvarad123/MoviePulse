import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { listFilms, getFilmDetail } from "@/lib/queries";
import { parseTerms, type CostLine, type RevenueLine, type RevenueStatus } from "@/lib/analytics/finance";
import { cityOpportunities } from "@/lib/analytics/markets";
import type { ReleaseFilm } from "@/lib/analytics/release";

const {
  filmFinancials, costLines, revenueLines, campaigns, campaignMetrics, linkClicks, funnelEntries, theatreStats,
  competitorSets, competitorActivities, aiOutputs, partners, snapshots,
} = schema;

// ---- Money -------------------------------------------------------------------------------

export async function getFinancials(userId: string, filmId: number) {
  const [f] = await db.select().from(filmFinancials).where(and(eq(filmFinancials.userId, userId), eq(filmFinancials.filmId, filmId)));
  const costs = await db.select().from(costLines).where(and(eq(costLines.userId, userId), eq(costLines.filmId, filmId))).orderBy(asc(costLines.id));
  const revenue = await db.select({ r: revenueLines, partner: partners.name }).from(revenueLines)
    .leftJoin(partners, eq(partners.id, revenueLines.partnerId))
    .where(and(eq(revenueLines.userId, userId), eq(revenueLines.filmId, filmId))).orderBy(asc(revenueLines.id));
  return {
    terms: parseTerms(f?.terms),
    expectedLifetimeCr: f?.expectedLifetimeCr ?? null,
    panIndia: f?.panIndia ?? false,
    hasSetup: !!f || costs.length > 0,
    costs: costs as (typeof costs[number] & CostLine)[],
    revenue: revenue.map((x) => ({ ...x.r, partnerName: x.partner, status: x.r.status as RevenueStatus })) as (typeof revenueLines.$inferSelect & RevenueLine & { partnerName: string | null })[],
  };
}

// ---- Campaigns ---------------------------------------------------------------------------

export type CampaignRow = Awaited<ReturnType<typeof getCampaigns>>[number];

/** Campaigns for a film with their totals: tracked clicks and logged impressions, bookings, revenue. */
export async function getCampaigns(userId: string, filmId?: number) {
  const conds = [eq(campaigns.userId, userId)];
  if (filmId) conds.push(eq(campaigns.filmId, filmId));
  const rows = await db.select({ c: campaigns, partner: partners.name }).from(campaigns)
    .leftJoin(partners, eq(partners.id, campaigns.partnerId)).where(and(...conds)).orderBy(desc(campaigns.createdAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.c.id);
  const clicks = await db.select({ id: linkClicks.campaignId, n: sql<number>`count(*)::int` }).from(linkClicks)
    .where(inArray(linkClicks.campaignId, ids)).groupBy(linkClicks.campaignId);
  const metrics = await db.select({
    id: campaignMetrics.campaignId,
    impressions: sql<number>`coalesce(sum(${campaignMetrics.impressions}),0)::float8`,
    engagements: sql<number>`coalesce(sum(${campaignMetrics.engagements}),0)::float8`,
    bookings: sql<number>`coalesce(sum(${campaignMetrics.bookings}),0)::int`,
    revenueLakh: sql<number | null>`sum(${campaignMetrics.ticketRevenueLakh})::float8`,
  }).from(campaignMetrics).where(inArray(campaignMetrics.campaignId, ids)).groupBy(campaignMetrics.campaignId);
  return rows.map(({ c, partner }) => {
    const m = metrics.find((x) => x.id === c.id);
    return {
      ...c, partnerName: partner,
      clicks: clicks.find((x) => x.id === c.id)?.n ?? 0,
      impressions: m?.impressions ?? 0, engagements: m?.engagements ?? 0, bookings: m?.bookings ?? 0, revenueLakh: m?.revenueLakh ?? null,
    };
  });
}

export async function clicksByCity(userId: string, filmId: number) {
  return db.select({ city: linkClicks.city, n: sql<number>`count(*)::int` }).from(linkClicks)
    .innerJoin(campaigns, eq(campaigns.id, linkClicks.campaignId))
    .where(and(eq(campaigns.userId, userId), eq(campaigns.filmId, filmId)))
    .groupBy(linkClicks.city).orderBy(desc(sql`count(*)`));
}

export async function clicksByDay(userId: string, filmId: number) {
  return db.select({ day: linkClicks.day, n: sql<number>`count(*)::int` }).from(linkClicks)
    .innerJoin(campaigns, eq(campaigns.id, linkClicks.campaignId))
    .where(and(eq(campaigns.userId, userId), eq(campaigns.filmId, filmId)))
    .groupBy(linkClicks.day).orderBy(asc(linkClicks.day));
}

/** Spend and tracked clicks per channel across all of a producer's films — what the optimizer learns from. */
export async function channelPerformance(userId: string) {
  const all = await getCampaigns(userId);
  const by = new Map<string, { spentLakh: number; outcomes: number }>();
  for (const c of all) {
    const x = by.get(c.channel) ?? { spentLakh: 0, outcomes: 0 };
    x.spentLakh += c.spentLakh; x.outcomes += c.clicks;
    by.set(c.channel, x);
  }
  return [...by.entries()].map(([channel, v]) => ({ channel, ...v }));
}

// ---- Funnel and theatres -----------------------------------------------------------------

export async function getFunnelEntries(userId: string, filmId: number) {
  return db.select().from(funnelEntries).where(and(eq(funnelEntries.userId, userId), eq(funnelEntries.filmId, filmId))).orderBy(asc(funnelEntries.day));
}

export async function getTheatreStats(userId: string, filmId: number) {
  return db.select().from(theatreStats).where(and(eq(theatreStats.userId, userId), eq(theatreStats.filmId, filmId))).orderBy(desc(theatreStats.day), asc(theatreStats.city));
}

// ---- Ticket sales ------------------------------------------------------------------------

/** This producer's imported ticket-sales rows and import log for one film. */
export async function getTicketData(userId: string, filmId: number) {
  const { ticketSales: t, ticketImports: i } = schema;
  const [rows, imports] = await Promise.all([
    db.select({
      reportDay: t.reportDay, showDate: t.showDate, city: t.city, cinema: t.cinema, screens: t.screens, shows: t.shows,
      seats: t.seats, tickets: t.tickets, grossInr: t.grossInr, occupancyPct: t.occupancyPct,
    }).from(t).where(and(eq(t.userId, userId), eq(t.filmId, filmId))),
    db.select().from(i).where(and(eq(i.userId, userId), eq(i.filmId, filmId))).orderBy(desc(i.createdAt)),
  ]);
  return { rows, imports };
}

/**
 * Opening-day advance bookings for this producer's other films, by days before release, so a
 * new film's pace can be compared with the producer's own history.
 */
export async function otherOpeningPaces(userId: string, filmId: number) {
  const { ticketSales: t } = schema;
  return db.select({
    filmId: t.filmId, title: schema.films.title, reportDay: t.reportDay,
    daysBefore: sql<number>`(${schema.films.releaseDate} - ${t.reportDay})::int`,
    tickets: sql<number>`coalesce(sum(${t.tickets}), 0)::int`,
  }).from(t).innerJoin(schema.films, eq(schema.films.id, t.filmId))
    .where(and(eq(t.userId, userId), sql`${t.filmId} <> ${filmId}`, sql`${t.showDate} = ${schema.films.releaseDate}`, sql`${t.reportDay} < ${t.showDate}`))
    .groupBy(t.filmId, schema.films.title, schema.films.releaseDate, t.reportDay);
}

// ---- Competitors -------------------------------------------------------------------------

export async function getCompetitorIds(userId: string, filmId: number) {
  return (await db.select({ id: competitorSets.competitorId }).from(competitorSets)
    .where(and(eq(competitorSets.userId, userId), eq(competitorSets.filmId, filmId)))).map((r) => r.id);
}

export async function getActivities(userId: string, filmIds: number[]) {
  if (!filmIds.length) return [];
  return db.select().from(competitorActivities)
    .where(and(eq(competitorActivities.userId, userId), inArray(competitorActivities.filmId, filmIds))).orderBy(desc(competitorActivities.day));
}

export async function pulseHistories(filmIds: number[]) {
  const map = new Map<number, { day: string; pulse: number }[]>();
  if (!filmIds.length) return map;
  const rows = await db.select({ filmId: snapshots.filmId, day: snapshots.day, pulse: snapshots.pulse }).from(snapshots)
    .where(inArray(snapshots.filmId, filmIds)).orderBy(asc(snapshots.day));
  for (const r of rows) map.set(r.filmId, [...(map.get(r.filmId) ?? []), { day: r.day, pulse: r.pulse }]);
  return map;
}

// ---- AI outputs --------------------------------------------------------------------------

export async function latestAi(userId: string, filmId: number, kind: (typeof aiOutputs.$inferSelect)["kind"]) {
  const [row] = await db.select().from(aiOutputs)
    .where(and(eq(aiOutputs.userId, userId), eq(aiOutputs.filmId, filmId), eq(aiOutputs.kind, kind))).orderBy(desc(aiOutputs.createdAt)).limit(1);
  return row ?? null;
}

export async function listAi(userId: string, filmId: number, kind: (typeof aiOutputs.$inferSelect)["kind"], limit = 5) {
  return db.select().from(aiOutputs)
    .where(and(eq(aiOutputs.userId, userId), eq(aiOutputs.filmId, filmId), eq(aiOutputs.kind, kind))).orderBy(desc(aiOutputs.createdAt)).limit(limit);
}

// ---- Shared helpers ----------------------------------------------------------------------

/** Every tracked film in the shape the release and competitor engines use. */
export async function releaseFilms(): Promise<ReleaseFilm[]> {
  const all = await listFilms();
  return all.map((f) => ({
    id: f.id, title: f.title, language: f.language, genres: f.genres, releaseDate: f.releaseDate,
    pulse: f.latest?.pulse ?? null, views: f.latest?.trailerViews ?? null,
  }));
}

/** Film detail plus the city opportunity table for this producer's pan-India setting. */
export async function filmWithMarkets(userId: string, filmId: number) {
  const d = await getFilmDetail(filmId);
  if (!d) return null;
  const [f] = await db.select({ panIndia: filmFinancials.panIndia }).from(filmFinancials)
    .where(and(eq(filmFinancials.userId, userId), eq(filmFinancials.filmId, filmId)));
  const panIndia = f?.panIndia ?? false;
  const markets = cityOpportunities({ language: d.film.language, panIndia, buzz: d.cities });
  return { ...d, panIndia, markets };
}

export async function listPartners(kind?: "creator" | "agency" | "brand") {
  return db.select().from(partners).where(kind ? eq(partners.kind, kind) : undefined).orderBy(desc(partners.verified), asc(partners.name));
}

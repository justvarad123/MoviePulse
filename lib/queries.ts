import "server-only";
import { cache } from "react";
import { and, asc, desc, eq, inArray, sql, gte, isNull, or } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { istDay, addDays, daysBetween } from "@/lib/time";
import { openingWeekendDays } from "@/lib/analytics/forecast";
import { attention, type WikiLang } from "@/lib/sources/wikipedia";

const { films, snapshots, cityInterest, trailerReactions, boxOffice, campaignIdeas, watchlist, wikiPageviews, redditBuzz } = schema;

export type FilmCard = Awaited<ReturnType<typeof listFilms>>[number];

/** Films with their latest snapshot, previous-week Pulse and 14-day Pulse history. */
export async function listFilms(opts: { ids?: number[]; upcomingOnly?: boolean } = {}) {
  const today = istDay();
  const conds = [eq(films.tracked, true)];
  if (opts.ids) {
    if (opts.ids.length === 0) return [];
    conds.push(inArray(films.id, opts.ids));
  }
  if (opts.upcomingOnly) conds.push(or(isNull(films.releaseDate), gte(films.releaseDate, addDays(today, -7)))!);
  const rows = await db.select().from(films).where(and(...conds)).orderBy(sql`${films.releaseDate} asc nulls last`, asc(films.title));
  if (rows.length === 0) return [];

  const hist = await db.select({ filmId: snapshots.filmId, day: snapshots.day, pulse: snapshots.pulse, s: snapshots })
    .from(snapshots)
    .where(and(inArray(snapshots.filmId, rows.map((r) => r.id)), gte(snapshots.day, addDays(today, -20))))
    .orderBy(asc(snapshots.day));

  return rows.map((f) => {
    const h = hist.filter((x) => x.filmId === f.id);
    const latest = h.at(-1)?.s ?? null;
    const weekAgo = [...h].reverse().find((x) => daysBetween(x.day, latest?.day ?? today) >= 7);
    return {
      ...f,
      latest,
      pulseDelta: latest && weekAgo ? latest.pulse - weekAgo.pulse : null,
      pulseHistory: h.slice(-14).map((x) => x.pulse),
      daysToRelease: f.releaseDate ? daysBetween(today, f.releaseDate) : null,
    };
  });
}

export async function watchlistIds(userId: string) {
  return (await db.select({ id: watchlist.filmId }).from(watchlist).where(eq(watchlist.userId, userId))).map((r) => r.id);
}

export async function getFilmDetail(id: number) {
  const [film] = await db.select().from(films).where(eq(films.id, id));
  if (!film) return null;
  const today = istDay();
  const history = await db.select().from(snapshots).where(eq(snapshots.filmId, id)).orderBy(asc(snapshots.day));
  const latest = history.at(-1) ?? null;
  const [cityDay] = await db.select({ day: cityInterest.day }).from(cityInterest).where(eq(cityInterest.filmId, id)).orderBy(desc(cityInterest.day)).limit(1);
  const cities = cityDay
    ? await db.select({ city: cityInterest.city, value: cityInterest.value }).from(cityInterest)
        .where(and(eq(cityInterest.filmId, id), eq(cityInterest.day, cityDay.day))).orderBy(desc(cityInterest.value)).limit(8)
    : [];
  const [reaction] = await db.select().from(trailerReactions).where(eq(trailerReactions.filmId, id));
  const box = await db.select().from(boxOffice).where(eq(boxOffice.filmId, id)).orderBy(asc(boxOffice.day));

  // Reddit chatter (Monid, beta): the latest daily aggregate.
  const [reddit] = await db.select().from(redditBuzz).where(eq(redditBuzz.filmId, id)).orderBy(desc(redditBuzz.day)).limit(1);

  // Wikipedia attention by language: last 7 days vs the 7 before.
  const wikiRows = await db.select().from(wikiPageviews)
    .where(and(eq(wikiPageviews.filmId, id), gte(wikiPageviews.day, addDays(today, -16)))).orderBy(asc(wikiPageviews.day));
  const wikiLast = wikiRows.at(-1)?.day ?? null;
  const articles = film.wikiArticles ?? {};
  const languages = wikiLast
    ? attention(Object.keys(articles).map((lang) => ({
        lang: lang as WikiLang, article: articles[lang],
        days: wikiRows.filter((r) => r.lang === lang).map((r) => ({ day: r.day, views: r.views })),
      })), wikiLast)
    : [];

  const ideas = await db.select().from(campaignIdeas).where(eq(campaignIdeas.filmId, id)).orderBy(desc(campaignIdeas.createdAt), asc(campaignIdeas.id));
  const latestBatch = ideas[0]?.batchId;

  // Forecast vs actual, once the opening weekend is in.
  let opening: { actual: number; days: number; forecast: { low: number; high: number } | null } | null = null;
  if (film.releaseDate && box.length) {
    const days = openingWeekendDays(film.releaseDate);
    const got = box.filter((b) => days.includes(b.day));
    const pre = [...history].reverse().find((s) => s.day < film.releaseDate! && s.forecastLowCr != null);
    if (got.length) opening = {
      actual: Math.round(got.reduce((a, b) => a + b.grossCr, 0) * 10) / 10,
      days: got.length,
      forecast: pre ? { low: pre.forecastLowCr!, high: pre.forecastHighCr! } : null,
    };
  }

  return {
    film, history, latest, cities, languages, wikiThrough: wikiLast, reddit: reddit ?? null, reaction: reaction ?? null, box, opening,
    ideas: ideas.filter((i) => i.batchId === latestBatch),
    ideasGeneratedAt: ideas[0]?.createdAt ?? null,
    daysToRelease: film.releaseDate ? daysBetween(today, film.releaseDate) : null,
  };
}

/** Per-request cached film detail, shared by the film layout and its tabs. */
export const getFilmDetailCached = cache(getFilmDetail);

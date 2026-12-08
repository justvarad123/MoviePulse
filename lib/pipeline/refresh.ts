import "server-only";
import { and, asc, desc, eq, gte, isNull, lt, or, sql, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { getMovie, discoverUpcoming, type CastMember, type MovieDetails } from "@/lib/sources/tmdb";
import { getVideoStats, getComments, type VideoStats } from "@/lib/sources/youtube";
import { fetchTrends } from "@/lib/sources/trends";
import { findArticles, pageviews, WIKI_LANGS, type WikiLang } from "@/lib/sources/wikipedia";
import { syncAllInstagram } from "@/lib/pipeline/social";
import { syncReddit } from "@/lib/pipeline/reddit";
import { sentimentSplit } from "@/lib/analytics/sentiment";
import { reactionCurve } from "@/lib/analytics/reaction";
import { pulseScore, viewsPerDay } from "@/lib/analytics/scoring";
import { forecastOpening, calibrate, openingWeekendDays, type Calibration } from "@/lib/analytics/forecast";
import { istDay, addDays } from "@/lib/time";

const { films, snapshots, cityInterest, trailerReactions, boxOffice, jobRuns, wikiPageviews, actors, filmCast, actorPageviews } = schema;

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

/** Insert a film from TMDB, or update its metadata if it already exists. */
export async function upsertFilmFromTmdb(d: MovieDetails) {
  const values = {
    tmdbId: d.tmdbId, title: d.title, originalTitle: d.originalTitle, language: d.language, genres: d.genres,
    releaseDate: d.releaseDate, overview: d.overview, posterPath: d.posterPath, backdropPath: d.backdropPath,
    trailerYoutubeId: d.trailerYoutubeId,
  };
  const [row] = await db.insert(films).values(values)
    .onConflictDoUpdate({
      target: films.tmdbId,
      // Keep a trailer an admin set by hand if TMDB has none.
      set: { ...values, trailerYoutubeId: sql`coalesce(${d.trailerYoutubeId}, ${films.trailerYoutubeId})` },
    })
    .returning();
  if (d.cast?.length) await saveCast(row.id, d.cast);
  return row;
}

/** Store the billed cast (replacing the previous list) and make sure each actor exists. */
export async function saveCast(filmId: number, cast: CastMember[]) {
  const rows = await db.insert(actors).values(cast.map((c) => ({ tmdbId: c.tmdbId, name: c.name, profilePath: c.profilePath })))
    .onConflictDoUpdate({ target: actors.tmdbId, set: { name: sql`excluded.name`, profilePath: sql`excluded.profile_path` } })
    .returning({ id: actors.id, tmdbId: actors.tmdbId });
  const idOf = new Map(rows.map((r) => [r.tmdbId, r.id]));
  await db.delete(filmCast).where(eq(filmCast.filmId, filmId));
  await db.insert(filmCast).values(cast.map((c) => ({ filmId, actorId: idOf.get(c.tmdbId)!, billing: c.billing, character: c.character })))
    .onConflictDoNothing();
}

/**
 * Wikipedia attention per language for the film's top-billed actors. An actor shared by several
 * films is fetched once a day; the first fetch back-fills 30 days.
 */
export async function refreshActorWikipedia(filmId: number, today: string, top = 4) {
  const cast = await db.select({ a: actors }).from(filmCast).innerJoin(actors, eq(actors.id, filmCast.actorId))
    .where(and(eq(filmCast.filmId, filmId), lt(filmCast.billing, top)));
  const yesterday = addDays(today, -1);
  for (const { a } of cast) {
    if (a.wikiCheckedDay === today) continue;
    const found = await findArticles(a.tmdbId, "P4985");
    await db.update(actors).set({ wikidataId: found?.wikidataId ?? null, wikiArticles: found?.articles ?? {}, wikiCheckedDay: today }).where(eq(actors.id, a.id));
    if (!found) continue;
    const [have] = await db.select({ n: sql<number>`count(*)::int` }).from(actorPageviews).where(eq(actorPageviews.actorId, a.id));
    const from = addDays(yesterday, have.n > 0 ? -6 : -29);
    for (const lang of WIKI_LANGS.filter((l) => found.articles[l]) as WikiLang[]) {
      const days = await pageviews(lang, found.articles[lang]!, from, yesterday);
      if (days.length) await db.insert(actorPageviews).values(days.map((d) => ({ actorId: a.id, lang, day: d.day, views: d.views })))
        .onConflictDoUpdate({ target: [actorPageviews.actorId, actorPageviews.lang, actorPageviews.day], set: { views: sql`excluded.views` } });
    }
  }
}

/** Learn how far off the model has been, from films with entered opening-weekend numbers. */
export async function currentCalibration(): Promise<Calibration> {
  const released = await db.select({ id: films.id, releaseDate: films.releaseDate }).from(films)
    .where(lt(films.releaseDate, istDay()));
  const pairs: { actual: number; forecastMid: number }[] = [];
  for (const f of released) {
    if (!f.releaseDate) continue;
    const days = openingWeekendDays(f.releaseDate);
    const bo = await db.select({ day: boxOffice.day, gross: boxOffice.grossCr }).from(boxOffice)
      .where(and(eq(boxOffice.filmId, f.id), inArray(boxOffice.day, days)));
    if (bo.length < days.length) continue; // need the full weekend
    const [pre] = await db.select({ raw: snapshots.forecastRawMidCr }).from(snapshots)
      .where(and(eq(snapshots.filmId, f.id), lt(snapshots.day, f.releaseDate)))
      .orderBy(desc(snapshots.day)).limit(1);
    if (!pre?.raw) continue;
    pairs.push({ actual: bo.reduce((a, b) => a + b.gross, 0), forecastMid: pre.raw });
  }
  return calibrate(pairs);
}

export type FilmRefreshResult = { filmId: number; title: string; pulse: number | null; warnings: string[]; error?: string };

export async function refreshFilm(filmId: number, calibration?: Calibration): Promise<FilmRefreshResult> {
  const warnings: string[] = [];
  let [film] = await db.select().from(films).where(eq(films.id, filmId));
  if (!film) throw new Error(`Film ${filmId} not found`);
  const today = istDay();

  try {
    // 1. Metadata and trailer from TMDB.
    if (env.TMDB_API_KEY) {
      try { film = await upsertFilmFromTmdb(await getMovie(film.tmdbId)); }
      catch (e) { warnings.push(`TMDB: ${errText(e)}`); }
    } else warnings.push("TMDB: key not set");

    // 2. Trailer stats and comments from YouTube.
    let stats: VideoStats | null = null;
    let comments: { text: string; likes: number }[] = [];
    if (!film.trailerYoutubeId) warnings.push("No YouTube trailer found yet");
    else if (!env.YOUTUBE_API_KEY) warnings.push("YouTube: key not set");
    else {
      try {
        stats = (await getVideoStats([film.trailerYoutubeId])).get(film.trailerYoutubeId) ?? null;
        if (!stats) warnings.push("YouTube: trailer video not found (removed or private)");
        else {
          await db.update(films).set({ trailerDurationSec: stats.durationSec, trailerPublishedAt: stats.publishedAt }).where(eq(films.id, film.id));
          if (env.COMMENTS_PER_FILM > 0) comments = await getComments(film.trailerYoutubeId, env.COMMENTS_PER_FILM);
        }
      } catch (e) { warnings.push(`YouTube: ${errText(e)}`); }
    }

    const sentiment = sentimentSplit(comments);
    if (stats && comments.length) {
      const reaction = reactionCurve(comments, stats.durationSec);
      if (reaction) {
        const row = { durationSec: stats.durationSec, bucketSec: reaction.bucketSec, curve: reaction.curve, moments: reaction.moments, mentions: reaction.mentions, computedAt: new Date() };
        await db.insert(trailerReactions).values({ filmId: film.id, ...row }).onConflictDoUpdate({ target: trailerReactions.filmId, set: row });
      }
    }

    // 3. Search interest from Google Trends (best effort).
    const trends = await fetchTrends(film.title);
    if (trends.error) warnings.push(`Google Trends: ${trends.error}`);

    // 4. Attention by language from Wikipedia (public, keyless). Pageviews lag by a day,
    //    so the window ends yesterday; the first run back-fills 30 days of history.
    let wikiViews7d: number | null = null;
    if (env.WIKI_ENABLED === "true") {
      try { wikiViews7d = await refreshWikipedia(film.id, film.tmdbId, today); }
      catch (e) { warnings.push(`Wikipedia: ${errText(e)}`); }
      try { await refreshActorWikipedia(film.id, today); }
      catch (e) { warnings.push(`Wikipedia (cast): ${errText(e)}`); }
    }

    // 5. Pulse, using yesterday's (or older) snapshot for view growth.
    const [prev] = await db.select({ views: snapshots.trailerViews, day: snapshots.day }).from(snapshots)
      .where(and(eq(snapshots.filmId, film.id), lt(snapshots.day, today))).orderBy(desc(snapshots.day)).limit(1);
    const vpd = stats ? viewsPerDay({ views: stats.views, day: today }, prev?.views != null ? { views: prev.views, day: prev.day } : null, stats.publishedAt) : null;
    const { pulse, parts } = pulseScore({
      views: stats?.views ?? null, viewsPerDay: vpd, likes: stats?.likes ?? null, comments: stats?.comments ?? null,
      sentiment: sentiment ? { positive: sentiment.positive, negative: sentiment.negative } : null, trendsIndex: trends.index,
      wikiViews7d,
    });
    const hasSignal = Object.keys(parts).length > 0;

    // 6. Forecast, only while the film is still ahead of release.
    const cal = calibration ?? (await currentCalibration());
    const upcoming = !film.releaseDate || film.releaseDate >= today;
    const raw = upcoming ? forecastOpening({ views: stats?.views ?? null, pulse, language: film.language }, { factor: 1, films: 0 }) : null;
    const fc = upcoming ? forecastOpening({ views: stats?.views ?? null, pulse, language: film.language }, cal) : null;

    if (hasSignal) {
      const row = {
        trailerViews: stats?.views ?? null, trailerLikes: stats?.likes ?? null, trailerComments: stats?.comments ?? null,
        trendsIndex: trends.index, wikiViews7d, sentimentPos: sentiment?.positive ?? null, sentimentNeu: sentiment?.neutral ?? null,
        sentimentNeg: sentiment?.negative ?? null, commentsSampled: sentiment?.sampled ?? 0, pulse, pulseParts: parts,
        forecastLowCr: fc?.low ?? null, forecastHighCr: fc?.high ?? null, forecastRawMidCr: raw?.mid ?? null,
        calibrationFilms: cal.films,
      };
      await db.insert(snapshots).values({ filmId: film.id, day: today, ...row })
        .onConflictDoUpdate({ target: [snapshots.filmId, snapshots.day], set: row });
    }

    if (trends.cities.length) {
      await db.delete(cityInterest).where(and(eq(cityInterest.filmId, film.id), eq(cityInterest.day, today)));
      await db.insert(cityInterest).values(trends.cities.map((c) => ({ filmId: film.id, day: today, city: c.city, value: c.value })));
    }

    await db.update(films).set({ lastRefreshedAt: new Date(), lastError: warnings.length ? warnings.join(" · ") : null }).where(eq(films.id, film.id));
    return { filmId: film.id, title: film.title, pulse: hasSignal ? pulse : null, warnings };
  } catch (e) {
    await db.update(films).set({ lastRefreshedAt: new Date(), lastError: errText(e) }).where(eq(films.id, film.id));
    return { filmId: film.id, title: film.title, pulse: null, warnings, error: errText(e) };
  }
}

/**
 * Find the film's Wikipedia articles (via Wikidata) and store daily pageviews per language.
 * Returns the last-7-day total, or null when the film has no article yet.
 */
export async function refreshWikipedia(filmId: number, tmdbId: number, today: string): Promise<number | null> {
  const found = await findArticles(tmdbId);
  await db.update(films).set({ wikidataId: found?.wikidataId ?? null, wikiArticles: found?.articles ?? {} }).where(eq(films.id, filmId));
  const langs = WIKI_LANGS.filter((l) => found?.articles[l]);
  if (!found || !langs.length) return null;

  const yesterday = addDays(today, -1);
  const [have] = await db.select({ n: sql<number>`count(*)::int` }).from(wikiPageviews).where(eq(wikiPageviews.filmId, filmId));
  const from = addDays(yesterday, have.n > 0 ? -13 : -29);
  let total = 0;
  for (const lang of langs as WikiLang[]) {
    const days = await pageviews(lang, found.articles[lang]!, from, yesterday);
    if (days.length) {
      await db.insert(wikiPageviews).values(days.map((d) => ({ filmId, lang, day: d.day, views: d.views })))
        .onConflictDoUpdate({ target: [wikiPageviews.filmId, wikiPageviews.lang, wikiPageviews.day], set: { views: sql`excluded.views` } });
    }
    total += days.filter((d) => d.day > addDays(yesterday, -7)).reduce((a, d) => a + d.views, 0);
  }
  return total;
}

/** Add upcoming Indian releases from TMDB that we aren't tracking yet. */
export async function discoverNewFilms(limit = 25) {
  const today = istDay();
  const found = await discoverUpcoming(today, addDays(today, env.DISCOVER_DAYS_AHEAD));
  const existing = new Set((await db.select({ t: films.tmdbId }).from(films)).map((r) => r.t));
  const fresh = found.filter((f) => !existing.has(f.id)).slice(0, limit);
  const added: string[] = [];
  for (const f of fresh) {
    try { added.push((await upsertFilmFromTmdb(await getMovie(f.id))).title); } catch { /* skip; next run retries */ }
  }
  return added;
}

/**
 * The scheduled job. Films refreshed longest ago go first, and the run stops starting new
 * films near the time budget, so a large slate is completed over successive runs.
 */
export async function refreshAll({ budgetMs = 240_000, discover = true } = {}) {
  const started = Date.now();
  const [run] = await db.insert(jobRuns).values({ kind: "refresh", status: "running" }).returning();
  const detail: Record<string, unknown> = {};
  try {
    if (discover && env.TMDB_API_KEY) {
      try { detail.discovered = await discoverNewFilms(); } catch (e) { detail.discoverError = errText(e); }
    }
    const today = istDay();
    const due = await db.select({ id: films.id }).from(films)
      .where(and(eq(films.tracked, true), or(isNull(films.releaseDate), gte(films.releaseDate, addDays(today, -21)))))
      .orderBy(sql`${films.lastRefreshedAt} asc nulls first`, asc(films.id));

    const cal = await currentCalibration();
    detail.calibration = cal;
    const results: FilmRefreshResult[] = [];
    const queue = [...due];
    const worker = async () => {
      while (queue.length && Date.now() - started < budgetMs) {
        const next = queue.shift()!;
        results.push(await refreshFilm(next.id, cal));
      }
    };
    await Promise.all([worker(), worker(), worker()]);

    // Connected Instagram accounts, within whatever budget is left.
    if (Date.now() - started < budgetMs) {
      try { detail.instagram = await syncAllInstagram({ deadline: started + budgetMs }); }
      catch (e) { detail.instagramError = errText(e); }
    }

    // Reddit chatter through Monid's free tier (optional; does nothing unless enabled).
    if (Date.now() - started < budgetMs) {
      try { detail.reddit = await syncReddit({ deadline: started + budgetMs }); }
      catch (e) { detail.redditError = errText(e); }
    }

    detail.refreshed = results.length;
    detail.remaining = queue.length;
    detail.failed = results.filter((r) => r.error).map((r) => ({ title: r.title, error: r.error }));
    detail.warnings = results.filter((r) => r.warnings.length).map((r) => ({ title: r.title, warnings: r.warnings }));
    const status = results.some((r) => r.error) || queue.length ? "partial" : "ok";
    await db.update(jobRuns).set({ status, detail, finishedAt: new Date() }).where(eq(jobRuns.id, run.id));
    return { runId: run.id, status, refreshed: results.length, remaining: queue.length, detail };
  } catch (e) {
    detail.error = errText(e);
    await db.update(jobRuns).set({ status: "failed", detail, finishedAt: new Date() }).where(eq(jobRuns.id, run.id));
    throw e;
  }
}

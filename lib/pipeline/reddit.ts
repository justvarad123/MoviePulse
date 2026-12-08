import "server-only";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { env } from "@/lib/env";
import { istDay, addDays } from "@/lib/time";
import { sentimentSplit } from "@/lib/analytics/sentiment";
import { monidEnabled, MonidLimitError } from "@/lib/sources/monid";
import { aboutFilm, postComments, searchPosts, type RedditComment } from "@/lib/sources/reddit";

const { films, redditBuzz, apiUsage, watchlist } = schema;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

// Up to 3 calls per film (1 search + comments on the 2 busiest threads).
const COMMENT_THREADS = 2;
const utcDay = () => new Date().toISOString().slice(0, 10);

/** Reserve one Monid call for today, or return false when today's budget is spent. */
async function reserveCall(): Promise<boolean> {
  const day = utcDay();
  const [row] = await db.insert(apiUsage).values({ day, source: "monid", calls: 1 })
    .onConflictDoUpdate({ target: [apiUsage.day, apiUsage.source], set: { calls: sql`${apiUsage.calls} + 1` }, where: sql`${apiUsage.calls} < ${env.MONID_DAILY_CALLS}` })
    .returning({ calls: apiUsage.calls });
  return !!row;
}

export async function monidCallsToday() {
  const [row] = await db.select({ calls: apiUsage.calls }).from(apiUsage).where(and(eq(apiUsage.day, utcDay()), eq(apiUsage.source, "monid")));
  return row?.calls ?? 0;
}

class BudgetSpent extends Error {}
async function spend<T>(fn: () => Promise<T>): Promise<T> {
  if (!(await reserveCall())) throw new BudgetSpent("Daily Monid budget used");
  return fn();
}

/** Search Reddit for one film and store today's aggregate. */
export async function refreshRedditFor(film: { id: number; title: string }): Promise<{ posts: number }> {
  const found = await spend(() => searchPosts(`"${film.title}"`));
  const matched = found.filter((p) => aboutFilm(p, film.title));
  const busiest = [...matched].filter((p) => p.comments > 0).sort((a, b) => b.comments - a.comments).slice(0, COMMENT_THREADS);

  const comments: RedditComment[] = [];
  for (const p of busiest) comments.push(...(await spend(() => postComments(p))));
  const sentiment = sentimentSplit(comments);

  const subs = new Map<string, number>();
  for (const p of matched) subs.set(p.subreddit, (subs.get(p.subreddit) ?? 0) + 1);
  const row = {
    posts: matched.length,
    comments: matched.reduce((a, p) => a + p.comments, 0),
    likes: matched.reduce((a, p) => a + p.likes, 0),
    sentimentPos: sentiment?.positive ?? null, sentimentNeu: sentiment?.neutral ?? null, sentimentNeg: sentiment?.negative ?? null,
    commentsSampled: sentiment?.sampled ?? 0,
    subreddits: [...subs].map(([name, posts]) => ({ name, posts })).sort((a, b) => b.posts - a.posts).slice(0, 6),
    threads: [...matched].sort((a, b) => b.comments + b.likes / 10 - (a.comments + a.likes / 10)).slice(0, 5)
      .map(({ title, url, subreddit, likes, comments: c, postedAt }) => ({ title, url, subreddit, likes, comments: c, postedAt })),
  };
  await db.insert(redditBuzz).values({ filmId: film.id, day: istDay(), ...row })
    .onConflictDoUpdate({ target: [redditBuzz.filmId, redditBuzz.day], set: row });
  return { posts: matched.length };
}

/**
 * Daily Reddit pass. Films releasing within the next 60 days (or released in the last 30) go
 * first, most-watchlisted first; films already done today are skipped. Stops at the deadline,
 * the daily call budget, or Monid's own free-tier limit.
 */
export async function syncReddit({ deadline }: { deadline: number }) {
  if (!monidEnabled()) return { skipped: "disabled" };
  const today = istDay();
  const done = new Set((await db.select({ id: redditBuzz.filmId }).from(redditBuzz).where(eq(redditBuzz.day, today))).map((r) => r.id));
  const candidates = await db.select({ id: films.id, title: films.title, watchers: sql<number>`count(${watchlist.userId})::int` })
    .from(films).leftJoin(watchlist, eq(watchlist.filmId, films.id))
    .where(and(gte(films.releaseDate, addDays(today, -30)), lte(films.releaseDate, addDays(today, 60))))
    .groupBy(films.id).orderBy(desc(sql`count(${watchlist.userId})`), films.releaseDate);

  let synced = 0, failed = 0, stopped: string | null = null;
  const errors: string[] = [];
  for (const f of candidates) {
    if (done.has(f.id)) continue;
    if (Date.now() > deadline) { stopped = "time budget"; break; }
    try { await refreshRedditFor(f); synced++; }
    catch (e) {
      if (e instanceof BudgetSpent || e instanceof MonidLimitError) { stopped = e.message; break; }
      failed++; errors.push(`${f.title}: ${errText(e)}`);
    }
  }
  return { synced, failed, stopped, errors: errors.slice(0, 5), callsToday: await monidCallsToday() };
}

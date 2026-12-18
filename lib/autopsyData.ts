import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { pullInputs } from "@/lib/pullData";
import { castPullByCity } from "@/lib/actorData";
import { activeAutopsyModels } from "@/lib/training";
import { getCampaigns, getFinancials, getTheatreStats, releaseFilms } from "@/lib/workspace";
import { breakEven, isMarketing, lineCost, nonTheatrical, totalInvestment } from "@/lib/analytics/finance";
import { assessDate } from "@/lib/analytics/release";
import { normalizeCity } from "@/lib/analytics/markets";
import { autopsy, flopRisk, riskFeatures, type AutopsyInput, type CauseKey } from "@/lib/analytics/autopsy";
import { addDays, daysBetween, istDay } from "@/lib/time";

const { filmAutopsies } = schema;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const posShare = (s: { sentimentPos: number | null; sentimentNeu: number | null; sentimentNeg: number | null } | undefined) => {
  if (!s) return null;
  const t = (s.sentimentPos ?? 0) + (s.sentimentNeu ?? 0) + (s.sentimentNeg ?? 0);
  return t > 0 ? (s.sentimentPos ?? 0) / t : null;
};

/**
 * Collect everything the Autopsy (released films) or the flop-risk warning (upcoming films)
 * needs from data MoviePulse already holds for this producer and film.
 */
export async function autopsyInputs(userId: string, filmId: number) {
  const pull = await pullInputs(userId, filmId);
  if (!pull) return null;
  const { fm, evidence, diagnosed } = pull;
  const film = fm.film;
  const today = istDay();
  const [fin, others, camps, theatre, castPull, models] = await Promise.all([
    getFinancials(userId, filmId), releaseFilms(), getCampaigns(userId, filmId), getTheatreStats(userId, filmId),
    castPullByCity(filmId, film.language), activeAutopsyModels(userId),
  ]);
  const terms = fin.terms;
  const expectedMultiple = models.legs[film.language] ?? terms.lifetimeMultiple.expected;
  const released = !!film.releaseDate && film.releaseDate <= today;

  // Pre-release signals: the last snapshot before release (or the latest, for an upcoming film).
  const cutoff = film.releaseDate && released ? film.releaseDate : addDays(today, 1);
  const pre = [...fm.history].reverse().find((s) => s.day < cutoff);
  const preFc = [...fm.history].reverse().find((s) => s.day < cutoff && s.forecastLowCr != null);
  const twoWeeks = pre ? [...fm.history].reverse().find((s) => s.day <= addDays(pre.day, -14) && s.trendsIndex != null) : undefined;
  const peers = film.releaseDate
    ? others.filter((o) => o.id !== film.id && o.language === film.language && o.releaseDate && o.views && Math.abs(daysBetween(o.releaseDate, film.releaseDate!)) <= 90).map((o) => o.views!)
    : [];
  const topCities = [...evidence].sort((a, b) => b.potential - a.potential).slice(0, 5);
  const castAvg = avg(topCities.map((e) => castPull.get(e.city)).filter((v): v is number => v != null));

  // Week-by-week theatre numbers after release (whole-day entries).
  const week = (n: number) => theatre.filter((t) => t.slot === "all" && film.releaseDate && Math.floor(daysBetween(film.releaseDate, t.day) / 7) === n);
  const occ = (n: number) => avg(week(n).map((t) => t.occupancyPct));
  const showsPerDay = (n: number) => { const rows = week(n); const ds = new Set(rows.map((r) => r.day)).size; return ds ? rows.reduce((a, r) => a + r.shows, 0) / ds : null; };
  const s1 = showsPerDay(0), s2 = showsPerDay(1);

  const after = film.releaseDate ? [...fm.history].reverse().find((s) => s.day >= addDays(film.releaseDate!, 3)) : undefined;

  let release: AutopsyInput["release"] = { pressure: 0, clashesBefore: [], clashesAfter: [], season: null };
  if (film.releaseDate) {
    const a = assessDate({ id: film.id, language: film.language, genres: film.genres }, film.releaseDate, others);
    const strong = a.clashes.filter((c) => c.overlap * c.strength >= 0.3);
    release = {
      pressure: a.pressure, season: a.season,
      clashesBefore: strong.filter((c) => c.daysApart <= 3).map((c) => c.film.title),
      clashesAfter: strong.filter((c) => c.daysApart > 3).map((c) => c.film.title),
    };
  }

  const diag = new Map(diagnosed.map((d) => [d.city, d.diagnosis]));
  const spendBy = new Map<string, number>();
  for (const c of camps) if (c.city && c.spentLakh > 0) { const k = normalizeCity(c.city); spendBy.set(k, (spendBy.get(k) ?? 0) + c.spentLakh); }

  const input: AutopsyInput = {
    film: { title: film.title, language: film.language, releaseDate: film.releaseDate ?? today, panIndia: fm.panIndia },
    today,
    money: {
      investmentCr: totalInvestment(fin.costs),
      marketingCr: fin.costs.filter((c) => isMarketing(c.category)).reduce((a, c) => a + lineCost(c), 0),
      nonTheatricalCr: nonTheatrical(fin.revenue, true),
      terms,
    },
    box: fm.box.map((b) => ({ day: b.day, grossCr: b.grossCr })),
    forecastOpeningCr: preFc ? (preFc.forecastLowCr! + preFc.forecastHighCr!) / 2 : null,
    expectedMultiple,
    prerelease: {
      trailerViews: pre?.trailerViews ?? null,
      peerMedianViews: peers.length >= 3 ? median(peers) : null,
      buzzTrendPct: pre?.trendsIndex != null && twoWeeks?.trendsIndex ? ((pre.trendsIndex - twoWeeks.trendsIndex) / twoWeeks.trendsIndex) * 100 : null,
      trailerSentiment: posShare(pre),
      pulse: pre?.pulse ?? null,
      castPull: castAvg,
    },
    post: {
      sentiment: released ? posShare(after) : null,
      occupancyW1: occ(0), occupancyW2: occ(1),
      showsChangePct: s1 && s2 != null ? ((s2 - s1) / s1) * 100 : null,
    },
    release,
    cities: diagnosed.map((d) => ({ city: d.city, potential: d.potential, diagnosis: d.diagnosis })),
    spend: [...spendBy].map(([city, lakh]) => ({ city, lakh, diagnosis: diag.get(city) ?? null })),
  };

  return { film, released, input, fin, hasMoney: fin.hasSetup && input.money.investmentCr > 0, models, expectedMultiple };
}

/** Run the autopsy and save it, keeping the producer's earlier verdicts on causes. */
export async function runAutopsy(userId: string, filmId: number) {
  const x = await autopsyInputs(userId, filmId);
  if (!x || !x.released || !x.hasMoney || !x.input.box.length) return null;
  const a = autopsy(x.input, x.models.causeWeights);
  const runFinished = !a.verdict.projected && a.verdict.daysInCinemas >= 28;
  const row = {
    userId, filmId, language: x.film.language, recoveryPct: a.verdict.recoveryPct, isFlop: a.isFlop, runFinished,
    multiple: a.verdict.multiple, features: a.features, computedAt: new Date(),
    causes: a.causes.map((c) => ({ key: c.key, strength: c.strength, lossSharePct: c.lossSharePct })),
  };
  await db.insert(filmAutopsies).values(row).onConflictDoUpdate({ target: [filmAutopsies.userId, filmAutopsies.filmId], set: row });
  return a;
}

export async function savedAutopsy(userId: string, filmId: number) {
  const [r] = await db.select().from(filmAutopsies).where(and(eq(filmAutopsies.userId, userId), eq(filmAutopsies.filmId, filmId)));
  return r ?? null;
}

export async function setCauseFeedback(userId: string, filmId: number, key: CauseKey, verdict: "confirmed" | "rejected" | null) {
  const patch = verdict ? sql`${filmAutopsies.feedback} || ${JSON.stringify({ [key]: verdict })}::jsonb` : sql`${filmAutopsies.feedback} - ${key}`;
  const res = await db.update(filmAutopsies).set({ feedback: patch }).where(and(eq(filmAutopsies.userId, userId), eq(filmAutopsies.filmId, filmId))).returning({ id: filmAutopsies.id });
  return res.length > 0;
}

/** Early warning for a film that hasn't released yet. */
export async function upcomingRisk(userId: string, filmId: number) {
  const x = await autopsyInputs(userId, filmId);
  if (!x || x.released) return null;
  const be = breakEven(x.fin.costs, x.fin.revenue, x.fin.terms);
  const f = riskFeatures(x.input, be.grossNeededCr, x.expectedMultiple);
  return { features: f, risk: flopRisk(f, x.models.risk), source: x.models.sources.flop_risk, hasMoney: x.hasMoney, input: x.input };
}

/**
 * Daily: re-run the autopsy for every producer's released film that has a budget entered, so
 * training always sees the latest outcomes without anyone opening the page. Runs older than
 * 150 days are final and are left alone.
 */
export async function refreshAutopsies() {
  const today = istDay();
  const pairs = await db.selectDistinct({ userId: schema.costLines.userId, filmId: schema.costLines.filmId }).from(schema.costLines)
    .innerJoin(schema.films, eq(schema.films.id, schema.costLines.filmId))
    .where(and(sql`${schema.films.releaseDate} <= ${today}`, sql`${schema.films.releaseDate} >= ${addDays(today, -150)}`));
  let saved = 0;
  for (const p of pairs) {
    try { if (await runAutopsy(p.userId, p.filmId)) saved++; } catch (e) { console.error("autopsy failed", p.filmId, e); }
  }
  return { films: pairs.length, saved };
}

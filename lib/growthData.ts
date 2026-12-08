import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { pullInputs } from "@/lib/pullData";
import { castPullByCity } from "@/lib/actorData";
import { activeModels } from "@/lib/training";
import { getCampaigns, getFinancials, getTicketData, releaseFilms } from "@/lib/workspace";
import { producerShareOfGross } from "@/lib/analytics/finance";
import { assessDate } from "@/lib/analytics/release";
import { normalizeCity } from "@/lib/analytics/markets";
import { DIAGNOSES, mainLanguage } from "@/lib/analytics/pull";
import {
  audienceGaps, campaignOptions, cityOpportunityScore, cityPopulationLakh, diffInDiff, learnFromTests, nextRupee, segmentFit, suggestControl,
  type Competition, type Point, type Slot,
} from "@/lib/analytics/cage";
import { istDay } from "@/lib/time";

const { experiments, cityInterest } = schema;

/** Everything the Growth Engine page needs, for one producer and film. */
export async function growthInputs(userId: string, filmId: number) {
  const pull = await pullInputs(userId, filmId);
  if (!pull) return null;
  const { fm, context, diagnosed, learned } = pull;
  const [castPull, trained] = await Promise.all([castPullByCity(filmId, fm.film.language), activeModels(userId)]);
  const evidence = pull.evidence.map((e) => ({ ...e, castPull: castPull.get(e.city) ?? null }));
  const film = fm.film;
  const today = istDay();

  const [fin, others, filmCampaigns] = await Promise.all([getFinancials(userId, filmId), releaseFilms(), getCampaigns(userId, filmId)]);
  const share = producerShareOfGross(fin.terms);
  const contributionPerTicket = fin.terms.avgTicketPrice * share;

  let competition: Competition | null = null;
  if (film.releaseDate) {
    const a = assessDate({ id: film.id, language: film.language, genres: film.genres }, film.releaseDate, others);
    competition = { pressure: a.pressure, clashes: a.clashes.filter((c) => c.overlap * c.strength >= 0.3).map((c) => c.film.title) };
  }

  const totalPotential = evidence.reduce((a, e) => a + e.potential, 0) || 1;
  const expected = (city: string) => ((evidence.find((e) => e.city === city)?.potential ?? 0) / totalPotential) * 100;

  const cities = diagnosed.map((d) => {
    const e = evidence.find((x) => x.city === d.city)!;
    const main = mainLanguage(d.city);
    const cos = cityOpportunityScore(e, d, context, competition, expected(d.city), trained.weights);
    const gaps = audienceGaps(e, d, context, main, expected(d.city));
    return { d, e, cos, gaps, main };
  }).sort((a, b) => b.cos.score - a.cos.score);

  // Experiments and their results.
  const exps = await db.select().from(experiments).where(and(eq(experiments.userId, userId), eq(experiments.filmId, filmId))).orderBy(desc(experiments.createdAt));
  const series = await seriesFor(userId, filmId, exps.flatMap((x) => [x.testCity, x.controlCity]));
  const tests = exps.map((x) => {
    const s = x.metric === "buzz" ? series.buzz : series.bookings;
    const result = x.status === "pending" ? null : diffInDiff(s.get(x.testCity) ?? [], s.get(x.controlCity) ?? [], x.startDay, x.endDay, today);
    return { ...x, result };
  });
  const testLearning = learnFromTests(tests.filter((t) => t.result).map((t) => ({ channel: t.channel, verdict: t.result!.verdict })));

  // Test outcomes feed back into the channel weights used to rank everything below.
  const learnedAll = new Map(learned);
  for (const [ch, t] of testLearning) {
    const base = learnedAll.get(ch) ?? { channel: ch, multiplier: 1, campaigns: 0, outcomesPerLakh: 0 };
    learnedAll.set(ch, { ...base, multiplier: Math.round(Math.max(0.5, Math.min(1.8, base.multiplier * t.multiplier)) * 100) / 100 });
  }

  const targets = cities.filter((c) => c.d.diagnosis !== "weak_reception" && c.d.diagnosis !== "momentum").slice(0, 4);
  const options = (targets.flatMap((c) => campaignOptions({
    city: c.d, gaps: c.gaps, film: context, learned: learnedAll, contributionPerTicket, cityPopulationLakh: cityPopulationLakh(c.d.city),
    problem: DIAGNOSES[c.d.diagnosis].meaning, models: trained.models,
  }))).sort((a, b) => b.impact.returnPerRupee - a.impact.returnPerRupee);

  // What is already planned against each option, by campaign name.
  const planned = new Map<string, number>();
  for (const c of filmCampaigns) planned.set(c.name, (planned.get(c.name) ?? 0) + c.plannedLakh);
  const slots: Slot[] = [];
  for (const o of options) {
    const key = `${o.tactic.name} · ${o.city}`;
    if (slots.some((s) => s.key === key)) continue;
    const c = cities.find((x) => x.d.city === o.city)!;
    slots.push({ key, city: c.d, tactic: o.tactic, segmentFit: segmentFit(context, c.main, c.d.tier)[o.segment], plannedLakh: planned.get(key) ?? 0 });
  }
  const next = nextRupee(slots, { film: context, learned: learnedAll, contributionPerTicket, population: cityPopulationLakh, models: trained.models });

  // A control city must have nothing running: skip cities in other tests or with approved or live campaigns.
  const busyCities = new Set<string>();
  for (const t of tests) if (t.status !== "stopped") { busyCities.add(t.testCity); busyCities.add(t.controlCity); }
  for (const c of filmCampaigns) if (c.city && (c.status === "approved" || c.status === "live")) busyCities.add(normalizeCity(c.city));

  const lead = targets[0] ?? null;
  // Lead with the best option for the city's main audience gap, not just the cheapest win.
  const top = lead ? options.find((o) => o.city === lead.d.city && o.segment === lead.gaps[0]?.segment) ?? options.find((o) => o.city === lead.d.city) ?? null : null;
  const control = lead ? suggestControl(lead.e, evidence, busyCities) : null;

  return {
    pull, evidence, busyCities, castData: castPull.size > 0, trained, film, context, cities, options, next, tests, testLearning, contributionPerTicket, share, terms: fin.terms, competition,
    strategy: lead && top ? { lead, top, control } : null, today,
  };
}

/** Daily series per city for the two test metrics: search buzz and booked tickets. */
export async function seriesFor(userId: string, filmId: number, cities: string[]) {
  const want = [...new Set(cities)];
  const buzz = new Map<string, Point[]>(), bookings = new Map<string, Point[]>();
  if (!want.length) return { buzz, bookings };
  const rows = await db.select({ day: cityInterest.day, city: cityInterest.city, value: cityInterest.value }).from(cityInterest)
    .where(eq(cityInterest.filmId, filmId)).orderBy(asc(cityInterest.day));
  const seen = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const c = normalizeCity(r.city);
    if (!want.includes(c)) continue;
    const m = seen.get(c) ?? new Map<string, number>();
    m.set(r.day, Math.max(m.get(r.day) ?? 0, r.value));
    seen.set(c, m);
  }
  // Cities missing from a day's Trends top list count as the floor value the rest of the app uses.
  const days = [...new Set(rows.map((r) => r.day))];
  for (const c of want) buzz.set(c, days.map((day) => ({ day, value: seen.get(c)?.get(day) ?? 15 })));

  const t = await getTicketData(userId, filmId);
  const byDay = new Map<string, Map<string, number>>();
  for (const r of t.rows) {
    const c = normalizeCity(r.city);
    if (!want.includes(c)) continue;
    const m = byDay.get(c) ?? new Map<string, number>();
    m.set(r.reportDay, (m.get(r.reportDay) ?? 0) + (r.tickets ?? 0));
    byDay.set(c, m);
  }
  const reportDays = [...new Set(t.rows.map((r) => r.reportDay))].sort();
  for (const c of want) bookings.set(c, reportDays.map((day) => ({ day, value: byDay.get(c)?.get(day) ?? 0 })));
  return { buzz, bookings };
}


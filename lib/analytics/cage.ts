// CAGE — Cinema Audience Growth Engine.
//
// Builds on the Pull Engine's per-city diagnosis (pull.ts) and adds five things:
//   1. City Opportunity Score   — COS = wA·A + wD·D + wI·I + wC·C + wR·R, then constraints
//                                 (shows available, competing releases, reception).
//   2. Audience gap detection   — which audience in the city is not responding (young, family,
//                                 local-language, mass), from the signals that proxy each one.
//   3. Campaign impact          — expected incremental tickets per option, as a range, and what
//                                 they are worth to the producer per rupee spent.
//   4. Next-rupee optimiser     — where the next ₹50,000 earns the most, given what is planned.
//   5. Incrementality tests     — test city vs a similar control city, difference-in-differences.
//
// Every estimate carries its assumptions. Benchmarks are starting priors and are replaced by
// the producer's own results as tracked campaigns and tests come in. Nothing here promises
// tickets: it ranks options by expected value under stated assumptions.

import type { CityDiagnosis, CityEvidence, FilmContext, Learned, Tactic } from "./pull";
import { PLAYBOOK } from "./pull";
import { CITIES } from "./markets";

/** Rough metro population in lakh, from the market-size index in markets.ts (size 10 ≈ 2 crore). */
export const cityPopulationLakh = (city: string) => (CITIES.find((c) => c.city === city)?.size ?? 2) * 20;

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));
const r0 = (v: number) => Math.round(v);
const r1 = (v: number) => Math.round(v * 10) / 10;

// ---- 1. City Opportunity Score ----------------------------------------------------------------

export const COS_WEIGHTS = { A: 0.3, D: 0.25, I: 0.15, C: 0.15, R: 0.15 } as const;
export const COS_LABELS = {
  A: "Addressable audience", D: "Unmet demand", I: "Interest signals", C: "Conversion potential", R: "Reachability",
} as const;
type Key = keyof typeof COS_WEIGHTS;

export type Competition = { pressure: number; clashes: string[] }; // from release.ts assessDate

export type CityOpportunityScore = {
  city: string; tier: 1 | 2; score: number; band: "High" | "Medium" | "Low";
  parts: Record<Key, number>; raw: number; constraints: string[]; why: string[];
};

/**
 * Opportunity is not the same as low buzz. A city scores high when the audience is large, much of
 * it is still unreached, there is some sign of interest to build on, people there convert, and we
 * have channels that reach them — and no hard constraint (no shows, a clash, a bad reception)
 * blocks the money from turning into tickets.
 */
export function cityOpportunityScore(e: CityEvidence, d: CityDiagnosis, film: FilmContext, competition: Competition | null, expectedShare: number, weights: Record<Key, number> = COS_WEIGHTS): CityOpportunityScore {
  const why: string[] = [];
  const A = e.potential;
  const D = clamp(d.headroom * 100);

  // Interest: search buzz is the base; Instagram share relative to market size and language
  // momentum nudge it. A city with zero interest is harder to grow than one with a little.
  let I = e.buzz ?? 15;
  if (e.igShare != null && expectedShare > 0) I += clamp((e.igShare / expectedShare - 1) * 20, -15, 15);
  if (e.languageMomentum != null) I += clamp(e.languageMomentum / 3, -10, 10);
  if (e.buzzWeekAgo != null && e.buzz != null) I += clamp((e.buzz - e.buzzWeekAgo) / 2, -10, 10);
  // A cast with a following here is latent interest the campaign can unlock.
  if (e.castPull != null) I += clamp((e.castPull - 40) / 4, -8, 12);
  I = clamp(I);

  // Conversion: do people here book once they know? Bookings vs buzz, link clicks per lakh.
  let C = 55;
  if (e.bookingShare != null && expectedShare > 0) C = clamp(40 + (e.bookingShare / expectedShare - 1) * 40);
  // ~200 booking-link clicks per ₹1 lakh is a strong city; scale that to 0–100.
  if (e.clicks != null && e.spendLakh) C = clamp(C * 0.6 + clamp((e.clicks / e.spendLakh) / 2) * 0.4);
  if (e.occupancyPct != null) C = clamp(C * 0.5 + e.occupancyPct * 0.5 + 10);
  if (film.sentimentPositive != null) C = clamp(C + (film.sentimentPositive - 0.5) * 30);

  // Reachability: how many good channels exist for this city and language.
  let R = e.tier === 1 ? 80 : 65;
  if (e.ownLanguage < 0.5) { R -= 20; why.push("Most people here watch films in another language: reach needs dubbed or subtitled assets"); }

  const parts = { A: r0(A), D: r0(D), I: r0(I), C: r0(C), R: r0(R) };
  const raw = (Object.keys(COS_WEIGHTS) as Key[]).reduce((a, k) => a + weights[k] * parts[k], 0);

  const constraints: string[] = [];
  let mult = 1;
  if (d.diagnosis === "weak_reception") { mult *= 0.3; constraints.push("Weak audience reception: more marketing won't fix it"); }
  if (d.diagnosis === "momentum") { mult *= 0.6; constraints.push("Already hot: little extra to gain from marketing"); }
  if (e.showsShare != null && expectedShare > 0 && e.showsShare < expectedShare * 0.6) {
    mult *= 0.75; constraints.push(`Only ${r1(e.showsShare)}% of shows for a ${r1(expectedShare)}% market: fix shows before spending`);
  }
  if (competition && competition.pressure >= 0.4) {
    mult *= Math.max(0.6, 1 - competition.pressure * 0.3);
    constraints.push(`Competing releases take attention${competition.clashes.length ? ` (${competition.clashes.slice(0, 2).join(", ")})` : ""}`);
  }
  const score = r0(clamp(raw * mult));

  if (A >= 60) why.push("Large reachable audience for this film's language and genre");
  if (D >= 60) why.push("Most of that audience hasn't been reached yet");
  if (I >= 45 && D >= 40) why.push("Some interest already to build on");
  if (e.castPull != null && e.castPull >= 60) why.push(`The cast has a strong following here (${e.castPull})`);
  if (e.castPull != null && e.castPull < 25 && A >= 50) why.push("The cast is little known here: lead with the story, not star appeal");
  if (C >= 65) why.push("People here tend to book once they know");
  if (C < 35) why.push("Conversion has been weak here");
  return { city: e.city, tier: e.tier, score, band: score >= 55 ? "High" : score >= 35 ? "Medium" : "Low", parts, raw: r0(raw), constraints, why };
}

// ---- 2. Audience gap detection ---------------------------------------------------------------

export type SegmentKey = "youth" | "family" | "regional" | "mass";
export const SEGMENT_INFO: Record<SegmentKey, { label: string; who: string }> = {
  youth: { label: "Young audiences", who: "18–30, college and first-jobbers; most active on Instagram and YouTube" },
  family: { label: "Family audiences", who: "Parents and multi-generation groups; plan outings and book in groups" },
  regional: { label: "Local-language audience", who: "People who mainly watch films in the city's own language" },
  mass: { label: "Mass & single-screen audience", who: "Fan-driven audiences of single screens and smaller multiplexes" },
};
export type GapStatus = "engaged" | "low_awareness" | "low_engagement" | "not_measured";
export const GAP_LABEL: Record<GapStatus, string> = {
  engaged: "Responding", low_awareness: "Low awareness", low_engagement: "Low engagement", not_measured: "Not measured yet",
};

export type AudienceGap = { segment: SegmentKey; fit: number; status: GapStatus; evidence: string; priority: number };

const YOUTH_G = ["Action", "Comedy", "Romance", "Horror", "Thriller", "Science Fiction", "Adventure", "Music"];
const FAMILY_G = ["Family", "Drama", "Animation", "History", "Comedy", "Fantasy"];
const MASS_G = ["Action", "Crime", "Thriller", "Drama"];
const FAN_LANGS = ["te", "ta", "kn", "ml"];

/** How strongly the film should appeal to each segment, from genre and language (0–1). */
export function segmentFit(film: Pick<FilmContext, "genres" | "language">, cityMainLanguage: string | null, tier: 1 | 2): Record<SegmentKey, number> {
  const share = (list: string[]) => (film.genres.length ? film.genres.filter((g) => list.includes(g)).length / Math.min(2, film.genres.length) : 0.5);
  return {
    youth: r1(clamp(0.45 + share(YOUTH_G) * 0.55, 0, 1)),
    family: r1(clamp(0.35 + share(FAMILY_G) * 0.6, 0, 1)),
    regional: cityMainLanguage && cityMainLanguage !== film.language ? 0.7 : 0,
    mass: r1(clamp(0.3 + share(MASS_G) * 0.4 + (FAN_LANGS.includes(film.language) ? 0.2 : 0) + (tier === 2 ? 0.1 : 0), 0, 1)),
  };
}

/**
 * Which audience in a city isn't responding. Each segment is read from the signal that best
 * proxies it: Instagram skews young, search reaches everyone (so a strong Instagram share with
 * weak search points at older and family audiences), Wikipedia language views track the
 * local-language audience, and occupancy and bookings track the mass audience after release.
 * Segments with no proxy say so rather than guess.
 */
export function audienceGaps(e: CityEvidence, d: CityDiagnosis, film: FilmContext, cityMainLanguage: string | null, expectedShare: number): AudienceGap[] {
  const fit = segmentFit(film, cityMainLanguage, e.tier);
  const gap = (s: GapStatus) => (s === "low_awareness" ? 1 : s === "low_engagement" ? 0.7 : s === "not_measured" ? 0.4 : 0.1);
  const out: AudienceGap[] = [];
  const igRatio = e.igShare != null && expectedShare > 0 ? e.igShare / expectedShare : null;
  const buzz = e.buzz;

  // Young
  let youth: GapStatus = "not_measured", youthEv = "No Instagram or college-campaign data for this city yet";
  if (igRatio != null) {
    youth = igRatio >= 0.9 ? "engaged" : igRatio >= 0.5 ? "low_engagement" : "low_awareness";
    youthEv = `${r1(e.igShare!)}% of your Instagram audience vs ${r1(expectedShare)}% expected`;
  } else if (buzz != null) {
    youth = buzz >= 50 ? "engaged" : buzz >= 30 ? "low_engagement" : "low_awareness";
    youthEv = `Read from search buzz ${buzz}/100 (no Instagram data)`;
  }
  out.push({ segment: "youth", fit: fit.youth, status: youth, evidence: youthEv, priority: 0 });

  // Family: search reaches beyond social media users.
  let fam: GapStatus = "not_measured", famEv = "No search data for this city yet";
  if (buzz != null) {
    fam = buzz >= 50 ? "engaged" : buzz >= 30 ? "low_engagement" : "low_awareness";
    famEv = `Search buzz ${buzz}/100`;
    if (igRatio != null && igRatio >= 0.9 && buzz < 40) { fam = "low_awareness"; famEv = `Young Instagram audience is engaged but broad search interest is only ${buzz}/100`; }
  } else if (d.diagnosis === "unaware") { fam = "low_awareness"; famEv = "Not in the search top list: awareness assumed low"; }
  out.push({ segment: "family", fit: fit.family, status: fam, evidence: famEv, priority: 0 });

  // Local-language
  if (fit.regional > 0) {
    let reg: GapStatus = "not_measured", regEv = "No Wikipedia views tracked in the local language";
    if (d.diagnosis === "language_gap") { reg = "low_awareness"; regEv = d.evidence[0] ?? "Few people here watch films in the film's language"; }
    else if (e.languageMomentum != null) {
      reg = e.languageMomentum >= 10 ? "engaged" : e.languageMomentum >= -5 ? "low_engagement" : "low_awareness";
      regEv = `Wikipedia views in ${cityMainLanguage?.toUpperCase()} ${e.languageMomentum >= 0 ? "+" : ""}${r0(e.languageMomentum)}% this week`;
    }
    out.push({ segment: "regional", fit: fit.regional, status: reg, evidence: regEv, priority: 0 });
  }

  // Mass
  let mass: GapStatus = "not_measured", massEv = "Needs ticket or occupancy data";
  if (e.occupancyPct != null) {
    mass = e.occupancyPct >= 55 ? "engaged" : e.occupancyPct >= 30 ? "low_engagement" : "low_awareness";
    massEv = `Occupancy ${r0(e.occupancyPct)}%`;
  } else if (e.bookingShare != null && expectedShare > 0) {
    const ratio = e.bookingShare / expectedShare;
    mass = ratio >= 0.9 ? "engaged" : ratio >= 0.5 ? "low_engagement" : "low_awareness";
    massEv = `${r1(e.bookingShare)}% of advance bookings vs ${r1(expectedShare)}% expected`;
  }
  out.push({ segment: "mass", fit: fit.mass, status: mass, evidence: massEv, priority: 0 });

  for (const g of out) g.priority = r0(g.fit * gap(g.status) * 100);
  return out.filter((g) => g.fit >= 0.3).sort((a, b) => b.priority - a.priority);
}

// ---- 3. Campaign impact prediction -----------------------------------------------------------

/**
 * Starting benchmarks per channel. cpmReach = ₹ to reach 1,000 people in the city once (net of
 * frequency); toTicket = share of people reached who buy a ticket because of it, for an
 * audience that fits the film and hasn't decided yet. These are deliberately conservative
 * priors, shown to the producer, and scaled by the producer's own results (learned multipliers).
 */
export const BENCHMARKS: Record<Tactic["channel"], { cpmReach: number; toTicket: number; label: string }> = {
  digital: { cpmReach: 450, toTicket: 0.004, label: "Instagram & digital ads" },
  youtube: { cpmReach: 600, toTicket: 0.0035, label: "YouTube" },
  influencers: { cpmReach: 700, toTicket: 0.006, label: "Creators & influencers" },
  college: { cpmReach: 2500, toTicket: 0.02, label: "College campaigns" },
  tv_radio: { cpmReach: 250, toTicket: 0.0015, label: "Regional TV & radio" },
  outdoor: { cpmReach: 300, toTicket: 0.001, label: "Outdoor & cinema screens" },
  experimental: { cpmReach: 3000, toTicket: 0.02, label: "Events & offers" },
  distribution: { cpmReach: 0, toTicket: 0, label: "Distribution" },
};

/** Which tactics speak to which audience. */
export const SEGMENT_TACTICS: Record<SegmentKey, string[]> = {
  youth: ["local_creators", "college_drive", "meme_pages", "retargeting", "city_hook"],
  family: ["fm_contest", "regional_press", "ticket_offer", "group_bookings", "city_hook"],
  regional: ["dubbed_cut", "regional_press", "city_hook", "local_creators"],
  mass: ["fan_clubs", "cast_visit", "cinema_screens", "hoardings", "fan_screenings"],
};

export type Objective = "Awareness" | "Consideration" | "Ticket conversion" | "Supply";
const OBJECTIVE: Record<Tactic["stage"], Objective> = {
  reach: "Awareness", localise: "Awareness", refresh: "Consideration", word_of_mouth: "Consideration", convert: "Ticket conversion", supply: "Supply",
};
const METRIC: Record<Objective, string> = {
  Awareness: "Search buzz in the city vs the control city",
  Consideration: "Engagement and booking-link clicks from the city",
  "Ticket conversion": "Incremental bookings vs the control city",
  Supply: "Shows and occupancy in the next report",
};

export type ImpactInput = {
  tactic: Tactic; city: CityDiagnosis; segmentFit: number; spendLakh: number;
  daysToRelease: number | null; learned?: Learned; contributionPerTicket: number; cityPopulationLakh: number;
  models?: TrainedModels;
};

/** Parameters learned by training.ts; absent parts fall back to the starting benchmarks. */
export type TrainedModels = { benchmarks?: Partial<Record<string, { cpmReach: number; toTicket: number }>>; calibration?: number };
export type Impact = {
  tickets: { low: number; mid: number; high: number }; reach: number;
  valueLakh: { low: number; mid: number; high: number }; returnPerRupee: number; assumptions: string[];
};

/** People reached for a spend, saturating at the reachable audience of the city. */
export function reachFor(spendLakh: number, cpmReach: number, audience: number) {
  if (cpmReach <= 0 || spendLakh <= 0) return 0;
  const linear = (spendLakh * 100_000 / cpmReach) * 1000;
  return audience * (1 - Math.exp(-linear / audience));
}

const BAND = { high: [0.7, 1.35], medium: [0.55, 1.6], low: [0.4, 1.9] } as const;

export function predictImpact(i: ImpactInput): Impact {
  const trained = i.models?.benchmarks?.[i.tactic.channel];
  const b = { ...BENCHMARKS[i.tactic.channel], ...(trained ?? {}) };
  const cal = i.models?.calibration ?? 1;
  // Reachable audience: city population share that watches films in this language and is not
  // already aware (headroom), in people.
  const audience = Math.max(1000, i.cityPopulationLakh * 100_000 * (i.city.potential / 100) * 0.35 * i.city.headroom);
  const reach = reachFor(i.spendLakh, b.cpmReach, audience);
  const timing = i.daysToRelease == null ? 0.8 : i.daysToRelease <= 0 ? (i.tactic.window === "pre" ? 0 : 0.8) : i.daysToRelease >= i.tactic.leadDays ? 1 : 0.5;
  const learnedMult = i.learned?.multiplier ?? 1;
  const mid = reach * b.toTicket * i.segmentFit * timing * learnedMult * cal;
  const [lo, hi] = BAND[i.city.confidence];
  const tickets = { low: r0(mid * lo), mid: r0(mid), high: r0(mid * hi) };
  const v = (t: number) => r1((t * i.contributionPerTicket) / 100_000);
  const valueLakh = { low: v(tickets.low), mid: v(tickets.mid), high: v(tickets.high) };
  const assumptions = [
    `${b.label}: about ₹${b.cpmReach} to reach 1,000 people; ${(b.toTicket * 100).toFixed(2)}% of a fitting, undecided audience books${trained ? " (trained on campaign results)" : " (starting benchmark)"}`,
    ...(cal !== 1 ? [`Calibrated ×${cal} from measured tests`] : []),
    `Audience fit ${Math.round(i.segmentFit * 100)}%${timing < 1 ? `, timing ${Math.round(timing * 100)}%` : ""}${learnedMult !== 1 ? `, your past results ×${learnedMult}` : ""}`,
    `Each ticket is worth ₹${r0(i.contributionPerTicket)} to you after GST and the exhibitor and distributor shares`,
  ];
  return { tickets, reach: r0(reach), valueLakh, returnPerRupee: i.spendLakh > 0 ? Math.round((valueLakh.mid / i.spendLakh) * 100) / 100 : 0, assumptions };
}

export type CampaignOption = {
  city: string; segment: SegmentKey; tactic: Tactic; objective: Objective; spendLakh: number;
  impact: Impact; confidence: CityDiagnosis["confidence"]; problem: string; why: string; metric: string; measure: string;
};

/** Ranked campaign options for one city: one per audience gap × tactic, best expected value first. */
export function campaignOptions(opts: {
  city: CityDiagnosis; gaps: AudienceGap[]; film: FilmContext; learned: Map<string, Learned>;
  contributionPerTicket: number; cityPopulationLakh: number; problem: string; perSegment?: number; models?: TrainedModels;
}): CampaignOption[] {
  const out: CampaignOption[] = [];
  for (const g of opts.gaps.filter((x) => x.status !== "engaged").slice(0, 3)) {
    const tactics = SEGMENT_TACTICS[g.segment].map((id) => PLAYBOOK.find((t) => t.id === id)!).filter((t) => t.channel !== "distribution");
    const ranked = tactics.map((t) => {
      const spend = r1(t.costLakh[opts.city.tier][0] || 0.5);
      const impact = predictImpact({ tactic: t, city: opts.city, segmentFit: g.fit, spendLakh: spend, daysToRelease: opts.film.daysToRelease, learned: opts.learned.get(t.channel), contributionPerTicket: opts.contributionPerTicket, cityPopulationLakh: opts.cityPopulationLakh, models: opts.models });
      return { t, spend, impact };
    }).filter((x) => x.impact.tickets.mid > 0).sort((a, b) => b.impact.returnPerRupee - a.impact.returnPerRupee);
    for (const x of ranked.slice(0, opts.perSegment ?? 2)) {
      const objective = OBJECTIVE[x.t.stage];
      out.push({
        city: opts.city.city, segment: g.segment, tactic: x.t, objective, spendLakh: x.spend, impact: x.impact, confidence: opts.city.confidence,
        problem: `${SEGMENT_INFO[g.segment].label}: ${GAP_LABEL[g.status].toLowerCase()}. ${opts.problem}`,
        why: `${x.t.how} Chosen because it reaches ${SEGMENT_INFO[g.segment].label.toLowerCase()} (${g.evidence.charAt(0).toLowerCase() + g.evidence.slice(1)}).`,
        metric: METRIC[objective], measure: `Run it as a test: compare ${opts.city.city} with a similar city where nothing runs, from 14 days before to the end of the campaign.`,
      });
    }
  }
  return out.sort((a, b) => b.impact.returnPerRupee - a.impact.returnPerRupee);
}

// ---- 4. Next-rupee optimiser ------------------------------------------------------------------

export type Slot = { key: string; city: CityDiagnosis; tactic: Tactic; segmentFit: number; plannedLakh: number };
export type NextRupee = { key: string; city: string; tactic: string; plannedLakh: number; extraTickets: number; extraValueLakh: number; returnPerRupee: number };

/**
 * The marginal question producers actually ask: with what is already planned, where does the
 * next ₹50,000 earn the most? Reach saturates, so a slot that is already well funded earns less
 * from the next rupee than a fresh one.
 */
export function nextRupee(slots: Slot[], opts: { incrementLakh?: number; film: FilmContext; learned: Map<string, Learned>; contributionPerTicket: number; population: (city: string) => number; models?: TrainedModels }): NextRupee[] {
  const inc = opts.incrementLakh ?? 0.5;
  const at = (s: Slot, spend: number) => predictImpact({ tactic: s.tactic, city: s.city, segmentFit: s.segmentFit, spendLakh: spend, daysToRelease: opts.film.daysToRelease, learned: opts.learned.get(s.tactic.channel), contributionPerTicket: opts.contributionPerTicket, cityPopulationLakh: opts.population(s.city.city), models: opts.models }).tickets.mid;
  return slots.map((s) => {
    // A new tactic must be bought at its minimum cost: the increment only counts once it is funded.
    const min = s.tactic.costLakh[s.city.tier][0];
    const base = s.plannedLakh >= min ? s.plannedLakh : 0;
    const extra = s.plannedLakh >= min ? at(s, base + inc) - at(s, base) : (at(s, Math.max(min, inc)) * inc) / Math.max(min, inc);
    return { key: s.key, city: s.city.city, tactic: s.tactic.name, plannedLakh: s.plannedLakh, extraTickets: r0(extra), extraValueLakh: Math.round(((extra * opts.contributionPerTicket) / 100_000) * 100) / 100, returnPerRupee: Math.round(((extra * opts.contributionPerTicket) / (inc * 100_000)) * 100) / 100 };
  }).filter((x) => x.extraTickets > 0).sort((a, b) => b.returnPerRupee - a.returnPerRupee);
}

// ---- 5. Incrementality tests -----------------------------------------------------------------

export type Point = { day: string; value: number };
export type TestResult = {
  verdict: "worked" | "no_effect" | "hurt" | "too_early" | "no_data";
  pre: { test: number; control: number } | null; post: { test: number; control: number } | null;
  lift: number | null; liftPct: number | null; noise: number | null; days: { pre: number; post: number }; explain: string;
};

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };

/**
 * Difference-in-differences: how much more the test city moved than the control city, from the
 * 14 days before the campaign to the campaign window. The lift must beat the normal day-to-day
 * wobble between the two cities before we call it a result.
 */
export function diffInDiff(test: Point[], control: Point[], start: string, end: string, today: string, preDays = 14): TestResult {
  const preStart = new Date(Date.parse(`${start}T00:00:00Z`) - preDays * 86_400_000).toISOString().slice(0, 10);
  const stop = end < today ? end : today;
  const c = new Map(control.map((p) => [p.day, p.value]));
  const paired = test.filter((p) => c.has(p.day)).map((p) => ({ day: p.day, t: p.value, c: c.get(p.day)! }));
  const pre = paired.filter((p) => p.day >= preStart && p.day < start);
  const post = paired.filter((p) => p.day >= start && p.day <= stop);
  const days = { pre: pre.length, post: post.length };
  if (!paired.length) return { verdict: "no_data", pre: null, post: null, lift: null, liftPct: null, noise: null, days, explain: "No overlapping data for the two cities yet." };
  if (pre.length < 3) return { verdict: "no_data", pre: null, post: null, lift: null, liftPct: null, noise: null, days, explain: "Need at least 3 days of data before the campaign started to set a baseline." };
  if (post.length < 3) return { verdict: "too_early", pre: { test: r1(mean(pre.map((p) => p.t))), control: r1(mean(pre.map((p) => p.c))) }, post: null, lift: null, liftPct: null, noise: null, days, explain: `Baseline set. ${post.length} of at least 3 campaign days measured so far.` };
  const preT = mean(pre.map((p) => p.t)), preC = mean(pre.map((p) => p.c));
  const postT = mean(post.map((p) => p.t)), postC = mean(post.map((p) => p.c));
  const lift = (postT - preT) - (postC - preC);
  const diffs = pre.map((p) => p.t - p.c);
  // Noise: wobble of the daily gap, scaled for averaging, with a floor so 3 flat days can't
  // produce a false "worked".
  const noise = Math.max(1, (sd(diffs) * 2) / Math.sqrt(Math.min(pre.length, post.length)));
  const liftPct = preT > 0 ? Math.round((lift / preT) * 100) : null;
  const verdict = lift > noise ? "worked" : lift < -noise ? "hurt" : "no_effect";
  const explain = verdict === "worked"
    ? `The test city rose ${r1(lift)} more than the control city, above the normal ±${r1(noise)} day-to-day gap.`
    : verdict === "hurt" ? `The test city fell ${r1(-lift)} behind the control city. Check what else happened there.`
    : `The difference (${r1(lift)}) is within the normal ±${r1(noise)} gap between the two cities: no clear effect yet.`;
  return { verdict, pre: { test: r1(preT), control: r1(preC) }, post: { test: r1(postT), control: r1(postC) }, lift: r1(lift), liftPct, noise: r1(noise), days, explain };
}

/** The most similar city to use as a control: same tier, similar language fit, market and buzz. */
export function suggestControl(test: CityEvidence, candidates: CityEvidence[], exclude: Set<string>): CityEvidence | null {
  const scored = candidates.filter((c) => c.city !== test.city && !exclude.has(c.city) && c.potential > 0).map((c) => ({
    c, d: (c.tier === test.tier ? 0 : 30) + Math.abs(c.ownLanguage - test.ownLanguage) * 40 + Math.abs(c.potential - test.potential) * 0.5 + Math.abs((c.buzz ?? 15) - (test.buzz ?? 15)) * 0.4,
  })).sort((a, b) => a.d - b.d);
  return scored[0]?.c ?? null;
}

/** Each experiment's outcome feeds back into the channel weights used everywhere else. */
export function learnFromTests(results: { channel: string; verdict: TestResult["verdict"] }[]): Map<string, { channel: string; wins: number; tests: number; multiplier: number }> {
  const by = new Map<string, { wins: number; tests: number; hurt: number }>();
  for (const r of results) {
    if (r.verdict === "too_early" || r.verdict === "no_data") continue;
    const x = by.get(r.channel) ?? { wins: 0, tests: 0, hurt: 0 };
    x.tests++; if (r.verdict === "worked") x.wins++; if (r.verdict === "hurt") x.hurt++;
    by.set(r.channel, x);
  }
  // Beta(1,1) prior on "a test of this channel works"; neutral = 0.5 → multiplier 1.
  return new Map([...by].map(([channel, x]) => {
    const rate = (x.wins + 1) / (x.tests + 2);
    return [channel, { channel, wins: x.wins, tests: x.tests, multiplier: Math.round(Math.max(0.7, Math.min(1.4, 0.4 + rate * 1.2)) * 100) / 100 }];
  }));
}

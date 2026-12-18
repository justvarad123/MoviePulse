// Box Office Autopsy — why a film lost money, and what to do about it.
//
// CAGE and the Pull Engine look forward: where should the next rupee go. The Autopsy looks
// back: where did the money go missing. It works in four steps:
//
//   1. Verdict          recovery = (theatrical receipts + non-theatrical deals) ÷ investment,
//                       with the lifetime projected from the week curve if the film is still on.
//   2. Shortfall split  lifetime gross = opening weekend × hold (lifetime ÷ opening). On a log
//                       scale the gap to break-even splits exactly into three buckets:
//                         economics  break-even needed more than the film could realistically open to
//                         opening    it opened below what its own pre-release forecast said
//                         hold       it fell off faster than a normal run
//                       Each bucket has different causes and different fixes.
//   3. Causes           ~14 causes, each scored 0–1 from evidence MoviePulse already holds, with a
//                       confidence that says how many signals backed it. A bucket's share of the
//                       loss is shared among its causes by strength × learned weight. A bucket no
//                       cause explains is reported as unexplained rather than guessed.
//   4. Fixes            for every cause: what can still be done for this film, and what to do
//                       differently on the next one, linked to the Pull Engine playbook.
//
// Learning (fitted in training.ts, stored as model versions):
//   cause_weights   producers confirm or reject each cause; causes producers keep confirming
//                   count for more next time, ones they keep rejecting for less.
//   flop_risk       a small logistic model on the pre-release signals of every autopsied film,
//                   so upcoming films get an early warning from the patterns that preceded flops.
//   legs_multiple   the real lifetime ÷ opening multiple per language, replacing the default.

import type { CityDiagnosis, Diagnosis } from "./pull";
import { producerShareOfGross, type Terms } from "./finance";
import { openingWeekendDays } from "./forecast";

const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const pct = (v: number) => Math.round(v * 100);

// ---- Inputs ----------------------------------------------------------------------------------

export type AutopsyInput = {
  film: { title: string; language: string; releaseDate: string; panIndia: boolean };
  today: string;
  money: { investmentCr: number; marketingCr: number; nonTheatricalCr: number; terms: Terms };
  box: { day: string; grossCr: number }[];
  /** Opening-weekend forecast mid (₹ Cr) from the last snapshot before release. */
  forecastOpeningCr: number | null;
  /** Lifetime ÷ opening for a normal run in this language (learned, else the producer's terms). */
  expectedMultiple?: number;
  prerelease: {
    trailerViews: number | null;
    /** Median trailer views of same-language films released around the same time. */
    peerMedianViews: number | null;
    /** % change in search interest over the last 14 days before release. */
    buzzTrendPct: number | null;
    /** Share of positive trailer comments, 0–1. */
    trailerSentiment: number | null;
    /** Pulse on the day before release, 0–100. */
    pulse: number | null;
    /** Average cast pull across the film's biggest markets, 0–100. */
    castPull: number | null;
  };
  post: {
    /** Share of positive audience comments after release, 0–1. */
    sentiment: number | null;
    /** Average occupancy in the first and second week, %. */
    occupancyW1: number | null;
    occupancyW2: number | null;
    /** % change in shows from week 1 to week 2 (negative = cut). */
    showsChangePct: number | null;
  };
  release: { pressure: number; clashesBefore: string[]; clashesAfter: string[]; season: string | null };
  /** City diagnoses around release (Pull Engine), weighted by each city's potential. */
  cities: Pick<CityDiagnosis, "city" | "potential" | "diagnosis">[];
  /** Campaign money by city, with that city's diagnosis at the time. */
  spend: { city: string; lakh: number; diagnosis: Diagnosis | null }[];
};

// ---- 1. Verdict -------------------------------------------------------------------------------

export type VerdictLabel = "Blockbuster" | "Hit" | "Recovered" | "Below cost" | "Flop" | "Disaster";
export type Verdict = {
  label: VerdictLabel; recoveryPct: number; projected: boolean; daysInCinemas: number;
  grossSoFarCr: number; lifetimeGrossCr: number; receiptsCr: number; nonTheatricalCr: number;
  totalRecoveredCr: number; investmentCr: number; profitCr: number;
  grossNeededCr: number; vsForecastPct: number | null;
};

export function verdictLabel(recovery: number): VerdictLabel {
  return recovery >= 2 ? "Blockbuster" : recovery >= 1.3 ? "Hit" : recovery >= 1 ? "Recovered" : recovery >= 0.75 ? "Below cost" : recovery >= 0.4 ? "Flop" : "Disaster";
}

/** Share of a normal run's lifetime gross earned by a given day (week curve, linear within a week). */
export function runShareByDay(days: number, t: Terms): number {
  const total = t.weekCurve.reduce((a, b) => a + b, 0) || 1;
  const curve = t.weekCurve.map((w) => w / total);
  if (days <= 0) return 0;
  let share = 0;
  for (let w = 0; w < 3; w++) {
    const d = Math.min(7, Math.max(0, days - w * 7));
    share += curve[w] * (d / 7);
  }
  // Week 4+ tails off over about three more weeks.
  share += curve[3] * clamp((days - 21) / 21);
  return clamp(share);
}

export function verdict(i: AutopsyInput, expectedMultiple: number): Verdict & { openingCr: number | null; multiple: number | null } {
  const t = i.money.terms;
  const share = producerShareOfGross(t);
  const days = Math.max(0, Math.round((Date.parse(i.today) - Date.parse(i.film.releaseDate)) / 86_400_000) + 1);
  const gross = i.box.filter((b) => b.day >= i.film.releaseDate).reduce((a, b) => a + b.grossCr, 0);
  const runShare = runShareByDay(days, t);
  // Project the lifetime while the film is still running; once ~95% of a normal run is in, take what's there.
  const projected = runShare < 0.95 && gross > 0 && runShare > 0;
  const lifetime = projected ? gross / runShare : gross;
  const receipts = lifetime * share;
  const total = receipts + i.money.nonTheatricalCr;
  const inv = i.money.investmentCr;
  const recovery = inv > 0 ? total / inv : 0;
  const ow = openingWeekendDays(i.film.releaseDate);
  const openRows = i.box.filter((b) => ow.includes(b.day));
  const opening = openRows.length ? openRows.reduce((a, b) => a + b.grossCr, 0) : null;
  const grossNeeded = Math.max(0, inv - i.money.nonTheatricalCr) / share;
  return {
    label: verdictLabel(recovery), recoveryPct: pct(recovery), projected, daysInCinemas: days,
    grossSoFarCr: r2(gross), lifetimeGrossCr: r2(lifetime), receiptsCr: r2(receipts), nonTheatricalCr: r2(i.money.nonTheatricalCr),
    totalRecoveredCr: r2(total), investmentCr: r2(inv), profitCr: r2(total - inv), grossNeededCr: r2(grossNeeded),
    vsForecastPct: opening != null && i.forecastOpeningCr ? pct(opening / i.forecastOpeningCr) : null,
    openingCr: opening != null ? r2(opening) : null,
    multiple: opening && opening > 0 ? r2(lifetime / opening) : null,
  };
}

// ---- 2. Shortfall split -----------------------------------------------------------------------

export type Bucket = "economics" | "opening" | "hold";
export const BUCKETS: Record<Bucket, { label: string; meaning: string }> = {
  economics: { label: "Budget vs market", meaning: "Even the opening its own pre-release numbers pointed to couldn't recover this investment." },
  opening: { label: "Opening weekend", meaning: "Fewer people came in the first weekend than the film's pre-release signals promised: a marketing, date or screens problem." },
  hold: { label: "Hold after the opening", meaning: "Collections fell off faster than a normal run: a reception, word-of-mouth or show-count problem." },
};

export type Split = {
  neededOpeningCr: number; expectedMultiple: number;
  gap: Record<Bucket, number>; // log-points of shortfall, ≥ 0
  sharePct: Record<Bucket, number>; // share of the shortfall, sums to 100 when there is one
};

/**
 * ln(needed lifetime ÷ actual lifetime) =
 *     ln(needed opening ÷ forecast opening)     economics
 *   + ln(forecast opening ÷ actual opening)     opening
 *   + ln(expected multiple ÷ actual multiple)   hold
 * Parts where the film did better than the benchmark count as zero.
 */
export function splitShortfall(v: { grossNeededCr: number; openingCr: number | null; multiple: number | null; lifetimeGrossCr: number }, forecastOpeningCr: number | null, expectedMultiple: number): Split | null {
  if (v.openingCr == null || v.openingCr <= 0 || v.multiple == null || v.grossNeededCr <= 0) return null;
  const neededOpening = v.grossNeededCr / expectedMultiple;
  const ln = (a: number, b: number) => Math.max(0, Math.log(a / b));
  const gap: Record<Bucket, number> = forecastOpeningCr && forecastOpeningCr > 0
    ? { economics: ln(neededOpening, forecastOpeningCr), opening: ln(forecastOpeningCr, v.openingCr), hold: ln(expectedMultiple, v.multiple) }
    : { economics: 0, opening: ln(neededOpening, v.openingCr), hold: ln(expectedMultiple, v.multiple) };
  const total = gap.economics + gap.opening + gap.hold;
  const sharePct = total > 0
    ? { economics: pct(gap.economics / total), opening: pct(gap.opening / total), hold: 0 }
    : { economics: 0, opening: 0, hold: 0 };
  if (total > 0) sharePct.hold = 100 - sharePct.economics - sharePct.opening;
  return { neededOpeningCr: r2(neededOpening), expectedMultiple: r2(expectedMultiple), gap: { economics: r2(gap.economics), opening: r2(gap.opening), hold: r2(gap.hold) }, sharePct };
}

// ---- 3. Causes --------------------------------------------------------------------------------

export type CauseKey =
  | "budget_too_high" | "rights_unsold"
  | "low_awareness" | "under_marketed" | "trailer_missed" | "interest_faded" | "release_clash" | "short_on_shows"
  | "language_gap" | "not_converting" | "spend_misallocated" | "weak_cast_pull"
  | "bad_word_of_mouth" | "shows_cut" | "new_releases";

export type Fix = { text: string; tactic?: string };
export type CauseInfo = { label: string; bucket: Bucket; now: Fix[]; next: Fix[] };

/** What each cause means and what to do about it. `tactic` links to a Pull Engine playbook entry. */
export const CAUSES: Record<CauseKey, CauseInfo> = {
  budget_too_high: {
    label: "Budget bigger than the market could return", bucket: "economics",
    now: [{ text: "Sell remaining rights (OTT, satellite, dubbing, overseas) now, while the theatrical run still gives them a price." }, { text: "Stop extra marketing spend that the box office can no longer pay back." }],
    next: [{ text: "Set the budget from the market up front: break-even gross should be at most about 70% of the forecast lifetime gross for the language and cast." }, { text: "Pre-sell OTT and satellite rights before release so at least 40–60% of the cost is covered before opening day." }, { text: "Run MoviePulse's Profit & budget scenarios before green-lighting spend above the expected case." }],
  },
  rights_unsold: {
    label: "Too little recovered from non-theatrical rights", bucket: "economics",
    now: [{ text: "Approach OTT, satellite and dubbing buyers with the run's best numbers (cities, occupancy, audience reactions) to close deals now." }],
    next: [{ text: "Close at least one non-theatrical deal before release, so the theatrical run carries less of the risk." }],
  },
  low_awareness: {
    label: "Too few people knew about the film", bucket: "opening",
    now: [{ text: "If it is still in cinemas, move money to the cities where it is holding and put audience reactions in front of them.", tactic: "audience_reactions" }],
    next: [{ text: "Start the campaign 4–6 weeks out and track trailer reach against same-language films every week; act if it is under 60% of the median.", tactic: "local_creators" }, { text: "Use the Growth Engine to reach the cities with the most unreached audience first.", tactic: "city_hook" }],
  },
  under_marketed: {
    label: "Marketing budget too small for the film's size", bucket: "opening",
    now: [{ text: "Concentrate whatever budget is left on the two or three cities still filling seats.", tactic: "retargeting" }],
    next: [{ text: "Plan marketing (P&A) at roughly 10–20% of the production cost for a theatrical release, and set it before the shoot ends." }],
  },
  trailer_missed: {
    label: "The trailer didn't land", bucket: "opening",
    now: [{ text: "Lead with the parts audiences liked (songs, scenes, reactions), not the trailer.", tactic: "audience_reactions" }],
    next: [{ text: "Test two or three trailer cuts with small audiences or small ad budgets and release the one that gets the best reaction." }, { text: "Use MoviePulse's trailer reaction curve to see which moments people talk about and build the campaign around them." }],
  },
  interest_faded: {
    label: "Interest peaked too early and faded before release", bucket: "opening",
    now: [{ text: "Give people a fresh reason to talk: a new song, a cast visit or a meme push.", tactic: "cast_visit" }],
    next: [{ text: "Time the big assets (trailer, songs, cast events) to build into release week instead of front-loading them.", tactic: "meme_pages" }, { text: "Watch the weekly buzz trend in MoviePulse and release a held-back asset as soon as it falls by 20%." }],
  },
  release_clash: {
    label: "Released into a crowded or clashing weekend", bucket: "opening",
    now: [{ text: "Focus on cities and audiences the clashing film doesn't reach (other languages, families, single screens).", tactic: "group_bookings" }],
    next: [{ text: "Pick the date with MoviePulse's release planner: avoid same-audience films within a week and big festival releases.", tactic: "more_shows" }],
  },
  short_on_shows: {
    label: "Not enough shows where the demand was", bucket: "opening",
    now: [{ text: "Take city demand numbers (bookings, occupancy) to the distributor and ask for more shows or better timings.", tactic: "more_shows" }],
    next: [{ text: "Lock show counts in the strongest cities with the distributor before release, backed by advance-booking data." }],
  },
  language_gap: {
    label: "Didn't reach audiences outside its home language", bucket: "opening",
    now: [{ text: "Release dubbed or subtitled cuts and local-language promos in the biggest other-language cities.", tactic: "dubbed_cut" }],
    next: [{ text: "Budget for dubbing, local-language trailers and regional press from the start of a pan-India plan.", tactic: "regional_press" }],
  },
  not_converting: {
    label: "People knew about it but didn't book", bucket: "opening",
    now: [{ text: "Remove friction: a first-week ticket offer, booking reminders and group bookings.", tactic: "ticket_offer" }],
    next: [{ text: "Plan conversion pushes (booking-link retargeting, offers) for the final 10 days, not just awareness.", tactic: "retargeting" }],
  },
  spend_misallocated: {
    label: "Marketing money went to the wrong cities", bucket: "opening",
    now: [{ text: "Stop spending in cities that are already hot or where the film isn't liked, and move it to cities with unreached audiences." }],
    next: [{ text: "Allocate city budgets with the Growth Engine's next-rupee optimiser and test each big spend against a control city." }],
  },
  weak_cast_pull: {
    label: "The cast had little pull in the key markets", bucket: "opening",
    now: [{ text: "Sell the story and audience reactions rather than the cast.", tactic: "audience_reactions" }],
    next: [{ text: "Check cast pull per city in MoviePulse before casting and pricing; where it is low, plan to sell the story, music or concept instead." }],
  },
  bad_word_of_mouth: {
    label: "Audiences didn't like it, so word of mouth hurt", bucket: "hold",
    now: [{ text: "Cut marketing spend in cities where occupancy is collapsing; marketing can't fix a film people don't like." }, { text: "Move to an early OTT window if the deal allows it." }],
    next: [{ text: "Run test screenings before locking the edit, and use paid previews to see word of mouth before committing the big spend.", tactic: "fan_screenings" }],
  },
  shows_cut: {
    label: "Shows were cut while people were still coming", bucket: "hold",
    now: [{ text: "Show exhibitors the occupancy per show and ask to keep evening and weekend shows.", tactic: "more_shows" }],
    next: [{ text: "Agree minimum show guarantees for week 2 with the distributor before release." }],
  },
  new_releases: {
    label: "New releases took its screens in week 2", bucket: "hold",
    now: [{ text: "Push group and family bookings on weekdays, when the new film's crowd is smaller.", tactic: "group_bookings" }],
    next: [{ text: "Check which films are releasing 1–2 weeks after your date, not only on the same weekend." }],
  },
};

export type Cause = {
  key: CauseKey; label: string; bucket: Bucket;
  strength: number; // 0–1
  confidence: "high" | "medium" | "low";
  evidence: string[];
  lossSharePct: number; // share of the whole shortfall
  lossCr: number; // ₹ Cr of the loss attributed to it
  now: Fix[]; next: Fix[];
};

type Scored = { key: CauseKey; strength: number; signals: number; evidence: string[] };

const potShare = (cities: AutopsyInput["cities"], pred: (d: Diagnosis) => boolean) => {
  const total = cities.reduce((a, c) => a + c.potential, 0);
  return total > 0 ? cities.filter((c) => pred(c.diagnosis)).reduce((a, c) => a + c.potential, 0) / total : 0;
};

/** Score every cause from the evidence. Causes with no evidence at all are left out. */
export function scoreCauses(i: AutopsyInput, v: ReturnType<typeof verdict>, forecastLifetimeCr: number | null): Scored[] {
  const out: Scored[] = [];
  const add = (key: CauseKey, strength: number, signals: number, evidence: string[]) => {
    if (signals > 0 && strength > 0.05) out.push({ key, strength: r2(clamp(strength)), signals, evidence });
  };
  const p = i.prerelease, post = i.post;

  // Economics
  if (forecastLifetimeCr != null && v.grossNeededCr > 0 && forecastLifetimeCr < v.grossNeededCr)
    add("budget_too_high", 1 - forecastLifetimeCr / v.grossNeededCr, 1, [`Break-even needed ₹${r1(v.grossNeededCr)} Cr gross; the pre-release signals pointed to about ₹${r1(forecastLifetimeCr)} Cr`]);
  const preCover = v.investmentCr > 0 ? i.money.nonTheatricalCr / v.investmentCr : null;
  if (preCover != null && preCover < 0.3)
    add("rights_unsold", (0.3 - preCover) / 0.3, 1, [`Only ${pct(preCover)}% of the investment came from OTT, satellite and other rights`]);

  // Opening: awareness
  const ratio = p.trailerViews != null && p.peerMedianViews ? p.trailerViews / p.peerMedianViews : null;
  {
    let s = 0, n = 0; const ev: string[] = [];
    if (ratio != null) { n++; s = Math.max(s, (1 - ratio) / 0.7); ev.push(`Trailer views ${pct(ratio)}% of the median for same-language films around its release`); }
    if (p.pulse != null) { n++; s = Math.max(s, (45 - p.pulse) / 30); ev.push(`Pulse ${p.pulse}/100 the day before release`); }
    const unaware = potShare(i.cities, (d) => d === "unaware");
    if (i.cities.length) { n++; s = Math.max(s, (unaware - 0.25) / 0.5); if (unaware > 0) ev.push(`${pct(unaware)}% of the film's market was still "not on the radar" at release`); }
    add("low_awareness", s, n, ev);
  }
  {
    const share = v.investmentCr > 0 ? i.money.marketingCr / v.investmentCr : null;
    if (share != null && share < 0.1 && (ratio == null || ratio < 1))
      add("under_marketed", (0.1 - share) / 0.08, 1, [`Marketing was ${pct(share)}% of the total investment`]);
  }
  if (p.trailerSentiment != null && p.trailerSentiment < 0.5)
    add("trailer_missed", (0.55 - p.trailerSentiment) / 0.3, 1, [`${pct(p.trailerSentiment)}% of trailer comments were positive`]);
  if (p.buzzTrendPct != null && p.buzzTrendPct < -10)
    add("interest_faded", (-p.buzzTrendPct - 10) / 40, 1, [`Search interest ${Math.round(p.buzzTrendPct)}% over the two weeks before release`]);
  if (i.release.pressure >= 0.3 || i.release.season) {
    const ev: string[] = [];
    if (i.release.clashesBefore.length) ev.push(`Shared the audience with ${i.release.clashesBefore.slice(0, 3).join(", ")}`);
    if (i.release.season) ev.push(`${i.release.season} at release`);
    add("release_clash", (i.release.pressure - 0.2) / 1 + (i.release.season ? 0.15 : 0), 1, ev.length ? ev : [`Competition pressure ${i.release.pressure}`]);
  }
  if (i.cities.length) {
    const short = potShare(i.cities, (d) => d === "short_on_shows");
    if (short > 0) add("short_on_shows", short / 0.4, 1, [`${pct(short)}% of the film's market had fewer shows than its demand`]);
    if (i.film.panIndia) {
      const gap = potShare(i.cities, (d) => d === "language_gap");
      if (gap > 0) add("language_gap", gap / 0.35, 1, [`${pct(gap)}% of the film's market didn't watch films in its language and wasn't given local-language assets`]);
    }
    const nc = potShare(i.cities, (d) => d === "not_converting");
    if (nc > 0) add("not_converting", nc / 0.4, 1, [`${pct(nc)}% of the film's market knew the film but wasn't booking`]);
  }
  {
    const total = i.spend.reduce((a, s) => a + s.lakh, 0);
    if (total > 0) {
      const wasted = i.spend.filter((s) => s.diagnosis === "momentum" || s.diagnosis === "weak_reception").reduce((a, s) => a + s.lakh, 0);
      if (wasted > 0) add("spend_misallocated", (wasted / total) / 0.5, 1, [`₹${r1(wasted)} lakh of ₹${r1(total)} lakh went to cities that were already hot or where the film wasn't liked`]);
    }
  }
  if (p.castPull != null && p.castPull < 40)
    add("weak_cast_pull", (40 - p.castPull) / 30, 1, [`Average cast pull ${Math.round(p.castPull)}/100 across the main markets`]);

  // Hold
  {
    let s = 0, n = 0; const ev: string[] = [];
    if (post.sentiment != null) { n++; s = Math.max(s, (0.55 - post.sentiment) / 0.3); ev.push(`${pct(post.sentiment)}% of audience comments after release were positive`); }
    if (post.occupancyW1 != null && post.occupancyW2 != null && post.occupancyW1 > 0) {
      n++; const drop = 1 - post.occupancyW2 / post.occupancyW1;
      s = Math.max(s, (drop - 0.35) / 0.4);
      ev.push(`Occupancy fell from ${Math.round(post.occupancyW1)}% in week 1 to ${Math.round(post.occupancyW2)}% in week 2`);
    }
    const wr = potShare(i.cities, (d) => d === "weak_reception" || d === "word_of_mouth");
    if (wr > 0) { n++; s = Math.max(s, wr / 0.5); ev.push(`${pct(wr)}% of the film's market showed a weak reception after release`); }
    add("bad_word_of_mouth", s, n, ev);
  }
  if (post.showsChangePct != null && post.showsChangePct < -30) {
    const held = post.occupancyW2 == null || post.occupancyW2 >= 30;
    if (held) add("shows_cut", (-post.showsChangePct - 30) / 40, 1, [`Shows ${Math.round(post.showsChangePct)}% in week 2${post.occupancyW2 != null ? ` while occupancy was still ${Math.round(post.occupancyW2)}%` : ""}`]);
  }
  if (i.release.clashesAfter.length)
    add("new_releases", Math.min(1, 0.3 * i.release.clashesAfter.length), 1, [`${i.release.clashesAfter.slice(0, 3).join(", ")} opened within the next two weeks`]);

  return out;
}

const confidenceOf = (signals: number): Cause["confidence"] => (signals >= 3 ? "high" : signals === 2 ? "medium" : "low");

export type CauseWeights = Partial<Record<CauseKey, number>>;

export type Autopsy = {
  verdict: ReturnType<typeof verdict>;
  split: Split | null;
  causes: Cause[];
  unexplained: { bucket: Bucket; sharePct: number }[];
  missing: string[];
  /** Pre-release features, saved so the flop-risk model can learn from this film. */
  features: RiskFeatures;
  isFlop: boolean;
};

/** The whole autopsy. A film that recovered its cost still gets one: what held it back. */
export function autopsy(i: AutopsyInput, weights: CauseWeights = {}): Autopsy {
  const expMult = i.expectedMultiple ?? i.money.terms.lifetimeMultiple.expected;
  const v = verdict(i, expMult);
  const forecastLifetime = i.forecastOpeningCr != null ? i.forecastOpeningCr * expMult : null;
  const split = splitShortfall(v, i.forecastOpeningCr, expMult);
  const scored = scoreCauses(i, v, forecastLifetime);
  const lossCr = Math.max(0, -v.profitCr);

  const causes: Cause[] = [];
  const unexplained: Autopsy["unexplained"] = [];
  for (const b of ["economics", "opening", "hold"] as Bucket[]) {
    const bucketShare = split ? split.sharePct[b] : 0;
    const inB = scored.filter((s) => CAUSES[s.key].bucket === b);
    const w = (s: Scored) => s.strength * (weights[s.key] ?? 1);
    const total = inB.reduce((a, s) => a + w(s), 0);
    // A bucket is only explained to the extent its strongest cause is strong.
    const explained = Math.min(1, Math.max(0, ...inB.map((s) => s.strength)) / 0.6);
    for (const s of inB) {
      const share = total > 0 ? bucketShare * explained * (w(s) / total) : 0;
      const info = CAUSES[s.key];
      causes.push({
        key: s.key, label: info.label, bucket: b, strength: s.strength, confidence: confidenceOf(s.signals), evidence: s.evidence,
        lossSharePct: Math.round(share), lossCr: r2((lossCr * share) / 100), now: info.now, next: info.next,
      });
    }
    const rest = Math.round(bucketShare * (1 - explained));
    if (rest >= 5) unexplained.push({ bucket: b, sharePct: rest });
  }
  causes.sort((a, b) => b.lossSharePct - a.lossSharePct || b.strength - a.strength);

  const missing: string[] = [];
  if (!i.box.length) missing.push("Daily box office: enter collections to measure the opening and the hold");
  if (i.forecastOpeningCr == null) missing.push("Pre-release forecast: without it, budget and opening problems can't be told apart");
  if (i.prerelease.peerMedianViews == null) missing.push("Same-language films around the release date, to compare trailer reach");
  if (i.post.occupancyW1 == null) missing.push("Theatre occupancy by week, to measure word of mouth");
  if (!i.spend.length) missing.push("Campaign spend by city, to check where the marketing money went");

  return { verdict: v, split, causes, unexplained, missing, features: riskFeatures(i, v.grossNeededCr, expMult), isFlop: v.recoveryPct < 100 };
}

// ---- 4. Flop-risk early warning ---------------------------------------------------------------

/** Signals known before release, each scaled so that 0 is neutral and positive is riskier. */
export type RiskFeatures = {
  reach: number | null; // −log(trailer views ÷ peer median)
  trailer: number | null; // 0.55 − positive share
  fading: number | null; // −buzz trend ÷ 100
  clash: number | null; // competition pressure
  budget: number | null; // log(break-even gross ÷ forecast lifetime)
  cast: number | null; // (50 − cast pull) ÷ 50
  marketing: number | null; // 0.12 − marketing share of investment
};
export const RISK_KEYS = ["reach", "trailer", "fading", "clash", "budget", "cast", "marketing"] as const;
export type RiskKey = (typeof RISK_KEYS)[number];
export const RISK_LABELS: Record<RiskKey, string> = {
  reach: "Trailer reach below similar films", trailer: "Trailer reaction", fading: "Interest fading", clash: "Release-date competition",
  budget: "Budget vs expected collections", cast: "Cast pull in key markets", marketing: "Marketing budget",
};

export function riskFeatures(i: Pick<AutopsyInput, "prerelease" | "release" | "money" | "forecastOpeningCr">, grossNeededCr: number, expectedMultiple: number): RiskFeatures {
  const p = i.prerelease;
  const fl = i.forecastOpeningCr != null ? i.forecastOpeningCr * expectedMultiple : null;
  return {
    reach: p.trailerViews != null && p.peerMedianViews ? r2(-Math.log(Math.max(1, p.trailerViews) / p.peerMedianViews)) : null,
    trailer: p.trailerSentiment != null ? r2(0.55 - p.trailerSentiment) : null,
    fading: p.buzzTrendPct != null ? r2(-p.buzzTrendPct / 100) : null,
    clash: r2(i.release.pressure),
    budget: fl && grossNeededCr > 0 ? r2(Math.log(grossNeededCr / fl)) : null,
    cast: p.castPull != null ? r2((50 - p.castPull) / 50) : null,
    marketing: i.money.investmentCr > 0 ? r2(0.12 - i.money.marketingCr / i.money.investmentCr) : null,
  };
}

export type RiskModel = { bias: number; coef: Record<RiskKey, number> };

/** Starting beliefs: every feature raises the risk, budget most. Replaced as autopsies come in. */
export const RISK_PRIOR: RiskModel = {
  bias: -0.4,
  coef: { reach: 0.8, trailer: 2.5, fading: 1.2, clash: 0.8, budget: 1.6, cast: 0.6, marketing: 3 },
};

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const feat = (f: RiskFeatures, k: RiskKey) => f[k] ?? 0; // missing = neutral

export function flopRisk(f: RiskFeatures, m: RiskModel = RISK_PRIOR) {
  const parts = RISK_KEYS.map((k) => ({ key: k, label: RISK_LABELS[k], contribution: r2(m.coef[k] * feat(f, k)), known: f[k] != null }));
  const z = m.bias + parts.reduce((a, p) => a + p.contribution, 0);
  const probability = sigmoid(z);
  const known = parts.filter((p) => p.known).length;
  return {
    probability: r2(probability),
    band: probability >= 0.6 ? "High" as const : probability >= 0.35 ? "Medium" as const : "Low" as const,
    drivers: parts.filter((p) => p.known && p.contribution > 0.1).sort((a, b) => b.contribution - a.contribution),
    known, confidence: known >= 5 ? "high" as const : known >= 3 ? "medium" as const : "low" as const,
  };
}

export type RiskSample = { id: number; userId: string; features: RiskFeatures; flop: boolean };

/**
 * Logistic regression pulled toward the prior: the penalty is on the distance from RISK_PRIOR,
 * not from zero, so a handful of films nudges it and many films move it a lot.
 */
export function fitRisk(samples: RiskSample[], lambda = 2, iters = 3000, lr = 0.1): RiskModel {
  if (samples.length < 2) return RISK_PRIOR;
  let bias = RISK_PRIOR.bias;
  const w = RISK_KEYS.map((k) => RISK_PRIOR.coef[k]);
  const X = samples.map((s) => RISK_KEYS.map((k) => feat(s.features, k)));
  const y = samples.map((s) => (s.flop ? 1 : 0));
  const n = samples.length;
  for (let it = 0; it < iters; it++) {
    let gb = 0; const gw = w.map(() => 0);
    for (let i = 0; i < n; i++) {
      const e = sigmoid(bias + X[i].reduce((a, x, j) => a + x * w[j], 0)) - y[i];
      gb += e / n;
      for (let j = 0; j < w.length; j++) gw[j] += (e * X[i][j]) / n;
    }
    bias -= lr * (gb + (lambda / n) * (bias - RISK_PRIOR.bias));
    for (let j = 0; j < w.length; j++) w[j] -= lr * (gw[j] + (lambda / n) * (w[j] - RISK_PRIOR.coef[RISK_KEYS[j]]));
  }
  return { bias: r2(bias), coef: Object.fromEntries(RISK_KEYS.map((k, j) => [k, r2(w[j])])) as Record<RiskKey, number> };
}

export const logLoss = (p: number, y: boolean) => -Math.log(clamp(y ? p : 1 - p, 1e-6, 1));

// ---- Learning from producer feedback -----------------------------------------------------------

export type CauseFeedback = { autopsyId: number; userId: string; key: CauseKey; strength: number; confirmed: boolean };

/**
 * Each cause gets a weight from how often producers confirm it when MoviePulse raises it.
 * Beta(2,2) prior, so a cause needs several confirmations or rejections to move far from 1.
 */
export function fitCauseWeights(feedback: CauseFeedback[]): CauseWeights {
  const by = new Map<CauseKey, { yes: number; n: number }>();
  for (const f of feedback) { const x = by.get(f.key) ?? { yes: 0, n: 0 }; x.n++; if (f.confirmed) x.yes++; by.set(f.key, x); }
  const out: CauseWeights = {};
  for (const [k, x] of by) out[k] = r2(clamp(0.3 + 1.4 * ((x.yes + 2) / (x.n + 4)), 0.5, 1.6));
  return out;
}

/** How well a weighting ranks the causes producers confirmed: share of confirmed causes in each autopsy's top 3. */
export function precisionAt3(feedback: CauseFeedback[], weightsFor: (autopsyId: number) => CauseWeights): number | null {
  const by = new Map<number, CauseFeedback[]>();
  for (const f of feedback) by.set(f.autopsyId, [...(by.get(f.autopsyId) ?? []), f]);
  let hit = 0, n = 0;
  for (const [id, list] of by) {
    if (!list.some((f) => f.confirmed)) continue;
    const w = weightsFor(id);
    const top = [...list].sort((a, b) => b.strength * (w[b.key] ?? 1) - a.strength * (w[a.key] ?? 1)).slice(0, 3);
    hit += top.filter((f) => f.confirmed).length / top.length; n++;
  }
  return n ? r2(hit / n) : null;
}

// ---- Learning the normal run length ----------------------------------------------------------

/** Median lifetime ÷ opening of finished runs, shrunk toward the default with `k` films' weight. */
export function fitLegsMultiple(runs: { multiple: number }[], prior: number, k = 4): number {
  const xs = runs.map((r) => r.multiple).filter((m) => m > 0.8 && m < 10).sort((a, b) => a - b);
  if (!xs.length) return prior;
  const med = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
  return r2((k * prior + xs.length * med) / (k + xs.length));
}

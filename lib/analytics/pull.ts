// MoviePulse Audience Pull Engine.
//
// For each city: (1) estimate where the audience sits in the funnel from every signal we have,
// (2) diagnose the single biggest reason the city is cold, (3) score a playbook of Indian
// theatrical tactics against that diagnosis, the city, the film and the calendar, (4) split a
// budget across city × tactic with diminishing returns, and (5) re-weight tactics by what the
// producer's own past campaigns actually returned.
//
// Every number is explainable: each city carries the evidence that produced its diagnosis and
// a confidence level that says how many independent signals backed it.

import type { CityOpportunity } from "./markets";
import { CITIES } from "./markets";

// ---- Inputs ----------------------------------------------------------------------------------

export type CityEvidence = {
  city: string;
  tier: 1 | 2;
  potential: number; // 0–100, reachable market size for this film (markets.ts)
  ownLanguage: number; // 0–1, share of the city that watches films in the film's language
  buzz: number | null; // Google Trends city value now, 0–100
  buzzWeekAgo: number | null; // same, ~7 days earlier
  igShare: number | null; // % of the producer's Instagram engaged audience from this city
  clicks: number | null; // tracked booking-link clicks from this city, last 14 days
  spendLakh: number | null; // campaign money already put into this city
  bookingShare: number | null; // % of advance tickets (ticket-sales import)
  showsShare: number | null; // % of shows/screens (theatre stats or ticket import)
  occupancyPct: number | null; // latest actual occupancy
  languageMomentum: number | null; // % week-on-week change in Wikipedia views in the city's main language
  castPull?: number | null; // 0–100, the billed cast's following in this city (actors.ts)
};

export type FilmContext = {
  daysToRelease: number | null; // negative after release
  genres: string[];
  language: string;
  panIndia: boolean;
  sentimentPositive: number | null; // 0–1 share of positive comments
};

// ---- Diagnosis -------------------------------------------------------------------------------

export type Diagnosis =
  | "unaware" | "language_gap" | "fading" | "not_converting" | "short_on_shows" | "word_of_mouth" | "weak_reception" | "momentum";

export const DIAGNOSES: Record<Diagnosis, { label: string; meaning: string }> = {
  unaware: { label: "Not on the radar", meaning: "Too few people here know the film exists. Reach comes first." },
  language_gap: { label: "Language barrier", meaning: "The audience is here, but the film doesn't speak their language yet. Local-language assets unlock it." },
  fading: { label: "Interest fading", meaning: "People knew about the film, but attention is dropping. It needs a fresh reason to talk about it." },
  not_converting: { label: "Aware, not booking", meaning: "People know the film but aren't buying tickets. Remove friction: offers, reminders, the right shows." },
  short_on_shows: { label: "Not enough shows", meaning: "Demand is ahead of supply. Ask the distributor for more shows before spending on ads." },
  word_of_mouth: { label: "Needs word of mouth", meaning: "The film is liked but seats aren't filling. Put real audience voices in front of the city." },
  weak_reception: { label: "Weak reception", meaning: "Audiences aren't responding well. Stop spending here and move the money." },
  momentum: { label: "Already hot", meaning: "Strong interest here already. Keep it fed and make booking easy; this is not a low-hype city." },
};

export type CityDiagnosis = {
  city: string; tier: 1 | 2; potential: number;
  diagnosis: Diagnosis;
  awareness: number; // 0–1 estimate
  headroom: number; // 0–1: how much audience is still there to pull
  pullScore: number; // 0–100: headroom × how fixable the problem is
  confidence: "high" | "medium" | "low";
  evidence: string[];
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Share each city would have if interest simply followed market size. */
function expectedShares(cities: CityEvidence[]) {
  const total = cities.reduce((a, c) => a + c.potential, 0) || 1;
  return new Map(cities.map((c) => [c.city, (c.potential / total) * 100]));
}

const FIXABILITY: Record<Diagnosis, number> = {
  unaware: 0.9, language_gap: 1, fading: 0.85, not_converting: 0.95, short_on_shows: 1, word_of_mouth: 0.8, weak_reception: 0.15, momentum: 0.35,
};

/** Read every available signal for each city and decide what's holding it back. */
export function diagnoseCities(cities: CityEvidence[], film: FilmContext): CityDiagnosis[] {
  const expected = expectedShares(cities);
  const released = film.daysToRelease != null && film.daysToRelease <= 0;
  const spent = cities.filter((c) => (c.spendLakh ?? 0) > 0 && c.clicks != null);
  const avgClicksPerLakh = spent.length ? spent.reduce((a, c) => a + c.clicks!, 0) / spent.reduce((a, c) => a + c.spendLakh!, 0) : null;

  return cities.map((c) => {
    const ev: string[] = [];
    let signals = 0;
    const exp = expected.get(c.city) ?? 0;

    // Awareness: search buzz is the main read; your own Instagram audience refines it.
    const parts: [number, number][] = [];
    if (c.buzz != null) { parts.push([c.buzz / 100, 0.6]); signals++; ev.push(`Search buzz ${c.buzz}/100`); }
    if (c.igShare != null && exp > 0) {
      parts.push([clamp01((c.igShare / exp) * 0.5), 0.4]); signals++;
      ev.push(`${r1(c.igShare)}% of your Instagram audience vs ${r1(exp)}% expected for its size`);
    }
    const awareness = parts.length ? parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0) : 0.15;
    if (!parts.length) ev.push("Not in the search top list: interest assumed low");

    const trend = c.buzz != null && c.buzzWeekAgo != null && c.buzzWeekAgo >= 20 ? (c.buzz - c.buzzWeekAgo) / c.buzzWeekAgo : null;
    if (trend != null) { signals++; ev.push(`Buzz ${trend >= 0 ? "up" : "down"} ${Math.abs(Math.round(trend * 100))}% in a week`); }
    if (c.languageMomentum != null) ev.push(`Wikipedia views in the local language ${c.languageMomentum >= 0 ? "+" : ""}${Math.round(c.languageMomentum)}% this week`);

    const clicksPerLakh = c.clicks != null && (c.spendLakh ?? 0) > 0 ? c.clicks / c.spendLakh! : null;
    if (clicksPerLakh != null) { signals++; ev.push(`${Math.round(clicksPerLakh)} booking-link clicks per ₹1 lakh${avgClicksPerLakh ? ` (film average ${Math.round(avgClicksPerLakh)})` : ""}`); }
    if (c.bookingShare != null) { signals++; ev.push(`${r1(c.bookingShare)}% of advance tickets vs ${r1(exp)}% expected`); }
    if (c.showsShare != null) { signals++; ev.push(`${r1(c.showsShare)}% of shows vs ${r1(exp)}% expected`); }
    if (c.occupancyPct != null) { signals++; ev.push(`Occupancy ${Math.round(c.occupancyPct)}%`); }

    const convertingPoorly =
      (c.bookingShare != null && exp > 0 && c.bookingShare < exp * 0.6 && awareness >= 0.4) ||
      (clicksPerLakh != null && avgClicksPerLakh != null && clicksPerLakh < avgClicksPerLakh * 0.6);
    const supplyShort = c.potential >= 35 && c.showsShare != null && exp > 0 && c.showsShare < exp * 0.5;
    const languageBarrier = film.panIndia && c.ownLanguage < 0.5 && c.potential >= 25;

    let d: Diagnosis;
    if (released && c.occupancyPct != null) {
      if (c.occupancyPct >= 60) d = "short_on_shows";
      else if (c.occupancyPct < 30 && film.sentimentPositive != null && film.sentimentPositive < 0.35) d = "weak_reception";
      else if (c.occupancyPct < 30) d = "word_of_mouth";
      else d = convertingPoorly ? "not_converting" : "momentum";
    } else if (supplyShort) d = "short_on_shows";
    else if (languageBarrier && awareness < 0.5) d = "language_gap";
    else if (trend != null && trend <= -0.25) d = "fading";
    else if (awareness >= 0.45) d = convertingPoorly || (c.bookingShare != null && c.bookingShare < exp) ? "not_converting" : "momentum";
    else d = "unaware";

    // Headroom: unreached audience for awareness problems, unconverted for conversion problems.
    const size = c.potential / 100;
    const headroom = clamp01(
      d === "unaware" || d === "language_gap" ? size * Math.pow(1 - awareness, 0.6)
        : d === "fading" ? size * Math.min(1, Math.abs(trend ?? 0.3) * 1.5 + 0.3)
        : d === "not_converting" ? size * (c.bookingShare != null && exp > 0 ? clamp01(1 - c.bookingShare / exp) * 0.8 + 0.2 : 0.6)
        : d === "short_on_shows" ? size * (c.showsShare != null && exp > 0 ? clamp01(1 - c.showsShare / exp) * 0.7 + 0.3 : 0.7)
        : d === "word_of_mouth" ? size * clamp01(1 - (c.occupancyPct ?? 30) / 100)
        : d === "momentum" ? size * 0.3 : size * 0.1,
    );

    return {
      city: c.city, tier: c.tier, potential: c.potential, diagnosis: d,
      awareness: Math.round(awareness * 100) / 100, headroom: Math.round(headroom * 100) / 100,
      pullScore: Math.round(100 * headroom * FIXABILITY[d]),
      confidence: (signals >= 3 ? "high" : signals === 2 ? "medium" : "low") as CityDiagnosis["confidence"],
      evidence: ev,
    };
  }).sort((a, b) => b.pullScore - a.pullScore);
}

// ---- Playbook --------------------------------------------------------------------------------

export type Stage = "reach" | "localise" | "refresh" | "convert" | "supply" | "word_of_mouth";
export type Tactic = {
  id: string; name: string; how: string; stage: Stage;
  channel: "digital" | "youtube" | "influencers" | "college" | "tv_radio" | "outdoor" | "experimental" | "distribution";
  costLakh: { 1: [number, number]; 2: [number, number] }; // per city, by tier
  leadDays: number; // must start at least this many days before release
  window: "pre" | "release" | "post" | "any";
  fixes: Partial<Record<Diagnosis, number>>; // 0–1: how well it addresses each diagnosis
  tier: { 1: number; 2: number }; // fit by city tier
  genres?: string[]; // stronger for these
  languages?: string[]; // stronger in these film languages
  kpi: string; // what to watch
};

const YOUTH = ["Action", "Comedy", "Romance", "Music", "Horror", "Thriller", "Science Fiction", "Adventure"];
const FAMILY = ["Family", "Drama", "Animation", "History", "Romance"];

export const PLAYBOOK: Tactic[] = [
  { id: "local_creators", name: "Local creator collabs", how: "3–5 creators based in the city (food, comedy, college pages) post their own take on a trailer moment, with the booking link.", stage: "reach", channel: "influencers",
    costLakh: { 1: [3, 8], 2: [1.5, 4] }, leadDays: 10, window: "pre", fixes: { unaware: 0.9, language_gap: 0.8, fading: 0.7, not_converting: 0.4, momentum: 0.4 }, tier: { 1: 1, 2: 1 }, genres: YOUTH, kpi: "City buzz and Instagram share up within 7 days" },
  { id: "dubbed_cut", name: "Local-language trailer & song cut", how: "Dub or subtitle the trailer and one song in the city's language, and run them as YouTube and Instagram ads in the city.", stage: "localise", channel: "youtube",
    costLakh: { 1: [2.5, 5], 2: [1.5, 3.5] }, leadDays: 14, window: "pre", fixes: { language_gap: 1, unaware: 0.5 }, tier: { 1: 1, 2: 0.9 }, kpi: "Views on the dubbed cut, and Wikipedia views in that language" },
  { id: "fm_contest", name: "FM radio contest", how: "RJ promos with a city contest (dialogue, song, quiz) and first-day-show tickets as prizes.", stage: "reach", channel: "tv_radio",
    costLakh: { 1: [3, 6], 2: [1, 3] }, leadDays: 7, window: "pre", fixes: { unaware: 0.8, fading: 0.6, language_gap: 0.5 }, tier: { 1: 0.8, 2: 1.2 }, genres: FAMILY, kpi: "Contest entries and city buzz" },
  { id: "regional_press", name: "Regional TV & press interviews", how: "Cast or director interviews on regional news channels, papers and YouTube talk shows in the local language.", stage: "reach", channel: "tv_radio",
    costLakh: { 1: [1, 3], 2: [0.5, 2] }, leadDays: 7, window: "pre", fixes: { unaware: 0.7, language_gap: 0.7, fading: 0.5 }, tier: { 1: 0.8, 2: 1.2 }, kpi: "Search buzz in the days after airing" },
  { id: "cast_visit", name: "Cast city visit / fan meet", how: "A mall, college or single-screen event with the cast, streamed live on Instagram, announced 5 days ahead.", stage: "refresh", channel: "experimental",
    costLakh: { 1: [8, 20], 2: [5, 12] }, leadDays: 10, window: "pre", fixes: { fading: 1, unaware: 0.8, not_converting: 0.6, momentum: 0.6 }, tier: { 1: 1.1, 2: 0.9 }, kpi: "Buzz spike, live viewers, advance bookings that week" },
  { id: "college_drive", name: "College ambassador drive", how: "Ambassadors in 5–10 colleges, fest tie-ins and student promo codes.", stage: "reach", channel: "college",
    costLakh: { 1: [2, 6], 2: [1, 3] }, leadDays: 14, window: "pre", fixes: { unaware: 0.7, not_converting: 0.6, fading: 0.5 }, tier: { 1: 1, 2: 1 }, genres: YOUTH, kpi: "Promo-code redemptions" },
  { id: "cinema_screens", name: "Cinema screen ads & lobby QR", how: "Trailer on screens before other films, plus lobby standees with a booking QR code.", stage: "convert", channel: "outdoor",
    costLakh: { 1: [2, 6], 2: [1, 3] }, leadDays: 7, window: "pre", fixes: { not_converting: 0.8, unaware: 0.5, momentum: 0.5 }, tier: { 1: 1, 2: 1 }, kpi: "QR scans and advance bookings in those cinemas" },
  { id: "hoardings", name: "Hoardings & transit branding", how: "Metro, bus and auto branding on routes near multiplexes in the week before release.", stage: "reach", channel: "outdoor",
    costLakh: { 1: [5, 15], 2: [2, 6] }, leadDays: 10, window: "pre", fixes: { unaware: 0.8, momentum: 0.4 }, tier: { 1: 1.1, 2: 0.8 }, kpi: "City buzz" },
  { id: "retargeting", name: "Booking-link retargeting", how: "Ads with a Book now button, shown only to people in the city who watched the trailer or clicked a link.", stage: "convert", channel: "digital",
    costLakh: { 1: [1, 4], 2: [0.5, 2] }, leadDays: 3, window: "any", fixes: { not_converting: 1, fading: 0.5, momentum: 0.7, word_of_mouth: 0.4 }, tier: { 1: 1, 2: 1 }, kpi: "Clicks per ₹1 lakh and bookings from the link" },
  { id: "ticket_offer", name: "Ticket offer with a platform or bank", how: "A city-limited offer (buy-one-get-one or a discount) through the ticketing platform or a bank card, for the first week.", stage: "convert", channel: "experimental",
    costLakh: { 1: [2, 6], 2: [1, 3] }, leadDays: 5, window: "any", fixes: { not_converting: 0.9, word_of_mouth: 0.6 }, tier: { 1: 1, 2: 1.1 }, genres: FAMILY, kpi: "Offer redemptions and occupancy" },
  { id: "fan_screenings", name: "Paid previews & fan screenings", how: "A few early shows for fans and local influencers the day before release, to seed reviews and reaction posts.", stage: "word_of_mouth", channel: "experimental",
    costLakh: { 1: [1, 4], 2: [0.5, 2] }, leadDays: 3, window: "release", fixes: { word_of_mouth: 1, fading: 0.6, not_converting: 0.5 }, tier: { 1: 1, 2: 1 }, kpi: "Review posts and opening-day occupancy" },
  { id: "audience_reactions", name: "Audience reaction reels", how: "Film real viewers' reactions outside the city's theatres and run them as local ads in the city's language.", stage: "word_of_mouth", channel: "digital",
    costLakh: { 1: [1, 3], 2: [0.5, 2] }, leadDays: 0, window: "post", fixes: { word_of_mouth: 1, not_converting: 0.5 }, tier: { 1: 1, 2: 1 }, kpi: "Occupancy over the next 3 days" },
  { id: "meme_pages", name: "Meme & fan pages", how: "Seed dialogue and scene templates to the city's and region's meme and fan pages.", stage: "refresh", channel: "influencers",
    costLakh: { 1: [1, 3], 2: [0.5, 2] }, leadDays: 7, window: "any", fixes: { fading: 0.8, unaware: 0.6, word_of_mouth: 0.5 }, tier: { 1: 1, 2: 1 }, genres: ["Comedy", "Action", "Romance", "Horror"], kpi: "Shares and buzz" },
  { id: "more_shows", name: "More shows & better timings", how: "Take the demand numbers to the distributor and exhibitors, and ask for more evening and weekend shows or bigger screens.", stage: "supply", channel: "distribution",
    costLakh: { 1: [0, 0], 2: [0, 0] }, leadDays: 0, window: "any", fixes: { short_on_shows: 1, not_converting: 0.3 }, tier: { 1: 1, 2: 1 }, kpi: "Shows and occupancy in the next report" },
  { id: "group_bookings", name: "Group & corporate bookings", how: "Offer block bookings to offices, housing societies and colleges, with a group rate.", stage: "convert", channel: "experimental",
    costLakh: { 1: [0.5, 2], 2: [0.5, 1.5] }, leadDays: 7, window: "any", fixes: { not_converting: 0.6, word_of_mouth: 0.5 }, tier: { 1: 1, 2: 1 }, genres: FAMILY, kpi: "Group tickets sold" },
  { id: "city_hook", name: "City-specific hook content", how: "A short cut made for the city: a line in local slang, a local landmark, or a \"this one's for you\" message from the cast.", stage: "refresh", channel: "digital",
    costLakh: { 1: [1, 3], 2: [0.5, 2] }, leadDays: 7, window: "pre", fixes: { unaware: 0.7, language_gap: 0.7, fading: 0.8 }, tier: { 1: 1, 2: 1.1 }, kpi: "Engagement on the city cut and buzz" },
  { id: "fan_clubs", name: "Fan clubs & WhatsApp communities", how: "Work with the star's fan associations and local communities to fill first-day shows with banners and celebrations.", stage: "convert", channel: "experimental",
    costLakh: { 1: [0.5, 2], 2: [0.5, 1.5] }, leadDays: 7, window: "pre", fixes: { not_converting: 0.7, fading: 0.6, momentum: 0.6 }, tier: { 1: 0.9, 2: 1.2 }, languages: ["te", "ta", "kn", "ml"], kpi: "First-day-show occupancy" },
];

// ---- Learning --------------------------------------------------------------------------------

export type PastCampaign = { channel: string; spentLakh: number; bookings: number; clicks: number };
export type Learned = { channel: string; multiplier: number; campaigns: number; outcomesPerLakh: number };

/**
 * Re-weight channels by the producer's own results. A booking counts as 1, a click as 0.1.
 * Each channel's rate is compared with the overall rate and shrunk towards 1 until there are
 * enough campaigns to trust it (k = 3 virtual campaigns at the prior).
 */
export function learnFromCampaigns(past: PastCampaign[], k = 3): Map<string, Learned> {
  const used = past.filter((p) => p.spentLakh > 0);
  const out = new Map<string, Learned>();
  const totalSpend = used.reduce((a, p) => a + p.spentLakh, 0);
  const totalOut = used.reduce((a, p) => a + p.bookings + p.clicks * 0.1, 0);
  if (!totalSpend || !totalOut) return out;
  const overall = totalOut / totalSpend;
  const by = new Map<string, PastCampaign[]>();
  for (const p of used) by.set(p.channel, [...(by.get(p.channel) ?? []), p]);
  for (const [channel, list] of by) {
    const spend = list.reduce((a, p) => a + p.spentLakh, 0);
    const outcomes = list.reduce((a, p) => a + p.bookings + p.clicks * 0.1, 0);
    const ratio = outcomes / spend / overall;
    const n = list.length;
    const multiplier = Math.max(0.6, Math.min(1.6, (k + n * ratio) / (k + n)));
    out.set(channel, { channel, multiplier: Math.round(multiplier * 100) / 100, campaigns: n, outcomesPerLakh: Math.round((outcomes / spend) * 10) / 10 });
  }
  return out;
}

// ---- Scoring ---------------------------------------------------------------------------------

export type TacticScore = {
  tactic: Tactic; score: number; valuePerLakh: number; costLakh: [number, number];
  timing: number; reasons: string[]; free: boolean;
};

function timingFit(t: Tactic, days: number | null): number {
  if (days == null) return t.window === "post" ? 0.3 : 0.8;
  const released = days <= 0;
  if (t.window === "post") return released ? 1 : days <= 3 ? 0.6 : 0.15;
  if (t.window === "release") return days >= 0 && days <= 7 ? 1 : days > 7 ? 0.5 : days >= -3 ? 0.6 : 0.2;
  if (t.window === "pre") { if (released) return 0; return days >= t.leadDays ? 1 : t.leadDays === 0 ? 1 : 0.3 + 0.7 * (days / t.leadDays); }
  return 1; // any
}

/** Score every playbook tactic for one diagnosed city. */
export function scoreTactics(c: CityDiagnosis, film: FilmContext, learned: Map<string, Learned>): TacticScore[] {
  return PLAYBOOK.map((t) => {
    const fix = t.fixes[c.diagnosis] ?? 0;
    const reasons: string[] = [];
    const timing = timingFit(t, film.daysToRelease);
    if (timing < 1 && timing > 0) reasons.push(film.daysToRelease != null && film.daysToRelease > 0 ? `Needs ${t.leadDays} days; ${film.daysToRelease} left` : "Late in the release window");
    const genre = t.genres ? (t.genres.some((g) => film.genres.includes(g)) ? 1.15 : 0.9) : 1;
    if (genre > 1) reasons.push(`Suits ${film.genres.filter((g) => t.genres!.includes(g)).slice(0, 2).join(" & ")} audiences`);
    const lang = t.languages ? (t.languages.includes(film.language) ? 1.25 : 0.8) : 1;
    if (lang > 1) reasons.push("Fan culture is strong for films in this language");
    const l = learned.get(t.channel);
    const learnedMult = l?.multiplier ?? 1;
    if (l && Math.abs(learnedMult - 1) >= 0.05) reasons.push(`${learnedMult > 1 ? "Worked" : "Underperformed"} in your past campaigns (${l.campaigns}, ${learnedMult > 1 ? "+" : ""}${Math.round((learnedMult - 1) * 100)}%)`);
    const score = fix * timing * t.tier[c.tier] * genre * lang * learnedMult;
    const cost = t.costLakh[c.tier];
    const mid = (cost[0] + cost[1]) / 2;
    const free = mid === 0;
    return { tactic: t, score: Math.round(score * 100) / 100, valuePerLakh: free ? Infinity : (score * c.headroom) / mid, costLakh: cost, timing, reasons, free };
  }).filter((s) => s.score >= 0.25).sort((a, b) => Number(b.free) - Number(a.free) || b.score - a.score || b.valuePerLakh - a.valuePerLakh);
}

// ---- Budget plan ------------------------------------------------------------------------------

export type PlanLine = {
  city: string; diagnosis: Diagnosis; tacticId: string; tactic: string; channel: Tactic["channel"];
  lakh: number; start: string | null; end: string | null; checkpoint: string | null; kpi: string; stopRule: string;
};
export type Plan = { lines: PlanLine[]; freeActions: { city: string; tactic: string; how: string }[]; unspentLakh: number; cityTotals: { city: string; lakh: number }[] };

const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Greedy allocation with diminishing returns. A tactic is either funded at least at its minimum
 * cost or not at all; extra money above the minimum earns less and less. No city takes more than
 * `cityCap` of the budget, and only the best `perCity` tactics per city are considered.
 */
export function buildPlan(opts: {
  budgetLakh: number; cities: CityDiagnosis[]; film: FilmContext & { releaseDate: string | null; today: string };
  learned: Map<string, Learned>; perCity?: number; cityCap?: number; step?: number;
}): Plan {
  const { budgetLakh, film, learned } = opts;
  const perCity = opts.perCity ?? 3, cap = (opts.cityCap ?? 0.35) * budgetLakh, step = opts.step ?? 0.5;
  type Item = { c: CityDiagnosis; s: TacticScore; alloc: number };
  const items: Item[] = [];
  const freeActions: Plan["freeActions"] = [];
  for (const c of opts.cities) {
    if (c.diagnosis === "weak_reception" || c.pullScore <= 0) continue;
    const scored = scoreTactics(c, film, learned);
    for (const s of scored.filter((x) => x.free && x.score >= 0.6)) freeActions.push({ city: c.city, tactic: s.tactic.name, how: s.tactic.how });
    for (const s of scored.filter((x) => !x.free).slice(0, perCity)) items.push({ c, s, alloc: 0 });
  }
  const cityAlloc = new Map<string, number>();
  let left = budgetLakh;
  const value = (it: Item) => {
    const [min, max] = it.s.costLakh;
    if (it.alloc >= max) return { chunk: 0, gain: -1 };
    const chunk = it.alloc === 0 ? min : Math.min(step, max - it.alloc);
    const mid = (min + max) / 2;
    const perLakh = it.s.valuePerLakh * (it.alloc === 0 ? 1 : Math.exp(-(it.alloc - min) / mid));
    return { chunk, gain: perLakh }; // compare per rupee so a big minimum doesn't win by size alone
  };
  for (let guard = 0; guard < 2000 && left > 1e-9; guard++) {
    let best: Item | null = null, bestGain = 0, bestChunk = 0;
    for (const it of items) {
      const { chunk, gain } = value(it);
      if (chunk <= 0 || chunk > left + 1e-9) continue;
      if ((cityAlloc.get(it.c.city) ?? 0) + chunk > cap + 1e-9) continue;
      if (gain > bestGain) { best = it; bestGain = gain; bestChunk = chunk; }
    }
    if (!best) break;
    best.alloc = Math.round((best.alloc + bestChunk) * 100) / 100;
    cityAlloc.set(best.c.city, Math.round(((cityAlloc.get(best.c.city) ?? 0) + bestChunk) * 100) / 100);
    left = Math.round((left - bestChunk) * 100) / 100;
  }

  const rel = film.releaseDate;
  const lines: PlanLine[] = items.filter((i) => i.alloc > 0).map(({ c, s, alloc }) => {
    const t = s.tactic;
    let start: string | null = null, end: string | null = null;
    if (rel) {
      start = t.window === "post" ? rel : addDaysIso(rel, -Math.max(t.leadDays, 1));
      if (start < film.today) start = film.today;
      end = t.window === "post" || t.window === "release" ? addDaysIso(rel, 7) : addDaysIso(rel, 2);
      if (end < start) end = start;
    }
    const checkpoint = start ? addDaysIso(start, Math.min(7, Math.max(3, Math.round(t.leadDays / 2)))) : null;
    return {
      city: c.city, diagnosis: c.diagnosis, tacticId: t.id, tactic: t.name, channel: t.channel, lakh: alloc, start, end, checkpoint,
      kpi: t.kpi,
      stopRule: checkpoint ? `If ${t.kpi.charAt(0).toLowerCase() + t.kpi.slice(1)} hasn't moved by ${checkpoint}, move what's left to the next city on the list.` : "Review after the first week.",
    };
  }).sort((a, b) => b.lakh - a.lakh);
  const cityTotals = [...cityAlloc.entries()].map(([city, lakh]) => ({ city, lakh })).sort((a, b) => b.lakh - a.lakh);
  return { lines, freeActions, unspentLakh: Math.max(0, Math.round(left * 100) / 100), cityTotals };
}

/** City → its main film language (highest affinity), for language-level signals. */
export function mainLanguage(city: string): string | null {
  const ref = CITIES.find((c) => c.city === city);
  if (!ref) return null;
  return Object.entries(ref.lang).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/** Evidence skeleton from the market table; the workspace fills in the rest. */
export function baseEvidence(markets: CityOpportunity[], language: string): CityEvidence[] {
  return markets.map((m) => {
    const ref = CITIES.find((c) => c.city === m.city);
    return {
      city: m.city, tier: m.tier, potential: m.potential, ownLanguage: ref?.lang[language] ?? 0,
      buzz: m.buzz, buzzWeekAgo: null, igShare: null, clicks: null, spendLakh: null, bookingShare: null, showsShare: null, occupancyPct: null, languageMomentum: null,
    };
  });
}

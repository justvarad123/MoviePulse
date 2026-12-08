// Marketing Budget Optimizer. Splits a promotional budget across channels and cities.
//
// Channel shares start from the campaign objective, then shift with the film's audience
// (genres), language and the mix of metro vs tier-2 cities, and finally with what the
// producer's own past campaigns actually returned. City shares follow the opportunity
// scores from markets.ts. Costs per 1,000 people reached are editable planning benchmarks.

import type { CityOpportunity } from "./markets";

export type Objective = "awareness" | "conversion" | "balanced";

export const CHANNELS = {
  digital: { label: "Instagram & digital ads", cpmRs: 120 },
  youtube: { label: "YouTube promotions", cpmRs: 150 },
  influencers: { label: "Regional influencers", cpmRs: 250 },
  college: { label: "College campaigns", cpmRs: 400 },
  tv_radio: { label: "Regional TV & radio", cpmRs: 70 },
  outdoor: { label: "Outdoor & cinema screens", cpmRs: 200 },
  experimental: { label: "Experimental campaigns", cpmRs: 180 },
} as const;
export type Channel = keyof typeof CHANNELS;
export const CHANNEL_KEYS = Object.keys(CHANNELS) as Channel[];

const BASE: Record<Objective, Record<Channel, number>> = {
  awareness: { digital: 26, youtube: 18, influencers: 16, college: 6, tv_radio: 18, outdoor: 8, experimental: 8 },
  conversion: { digital: 34, youtube: 14, influencers: 20, college: 10, tv_radio: 6, outdoor: 8, experimental: 8 },
  balanced: { digital: 30, youtube: 16, influencers: 18, college: 8, tv_radio: 12, outdoor: 8, experimental: 8 },
};

const YOUTH = ["Action", "Comedy", "Romance", "Music", "Horror", "Science Fiction", "Thriller", "Adventure"];
const FAMILY = ["Family", "Drama", "Animation", "History"];

export type Performance = { channel: string; spentLakh: number; outcomes: number }; // outcomes = tracked clicks or bookings

export type AllocationRow = { channel: Channel; label: string; lakh: number; reachK: number; cities: { city: string; lakh: number }[]; why: string };

export type Allocation = {
  totalLakh: number; objective: Objective; rows: AllocationRow[];
  cityTotals: { city: string; lakh: number; segment: string }[];
  notes: string[];
};

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

/** Round a list of amounts to `step` while keeping their sum exactly equal to `total`. */
export function roundPreservingTotal(values: number[], total: number, step: number): number[] {
  const units = Math.round(total / step);
  const raw = values.map((v) => v / step);
  const floors = raw.map(Math.floor);
  let left = units - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac);
  for (const o of order) { if (left <= 0) break; floors[o.i]++; left--; }
  return floors.map((u) => Math.round(u * step * 100) / 100);
}

export function optimize(opts: {
  budgetLakh: number;
  objective: Objective;
  genres: string[];
  language: string;
  cities: CityOpportunity[]; // the target cities, in priority order
  performance?: Performance[];
}): Allocation {
  const { budgetLakh, objective, genres, language } = opts;
  const notes: string[] = [];
  const w: Record<Channel, number> = { ...BASE[objective] };
  const why: Record<Channel, string[]> = Object.fromEntries(CHANNEL_KEYS.map((k) => [k, [] as string[]])) as Record<Channel, string[]>;
  why.digital.push(`${BASE[objective].digital}% base for ${objective}`);

  const youth = genres.some((g) => YOUTH.includes(g));
  const family = genres.some((g) => FAMILY.includes(g));
  if (youth) { w.college += 4; w.digital += 3; w.tv_radio -= 4; why.college.push("youth-skewing genre"); }
  if (family) { w.tv_radio += 6; w.college -= 3; why.tv_radio.push("family audience watches TV"); }
  if (language !== "hi" && language !== "en") { w.influencers += 4; w.tv_radio += 2; w.youtube -= 3; why.influencers.push("regional-language creators reach this audience best"); }

  const cities = opts.cities.length ? opts.cities : [];
  const tier2Share = cities.length ? cities.filter((c) => c.tier === 2).length / cities.length : 0;
  if (tier2Share >= 0.5) { w.tv_radio += 4; w.digital -= 2; w.outdoor += 1; why.tv_radio.push("most target cities are tier-2"); }
  const growShare = cities.length ? cities.filter((c) => c.segment === "grow").length / cities.length : 0;
  if (growShare >= 0.5 && objective !== "conversion") { w.youtube += 3; w.influencers += 2; w.college -= 2; why.youtube.push("low-hype cities need reach first"); }

  // Learn from the producer's own campaigns: cheaper outcomes earn a bigger share.
  const perf = (opts.performance ?? []).filter((p) => p.spentLakh > 0 && p.outcomes > 0 && p.channel in CHANNELS);
  if (perf.length >= 2) {
    const cost = new Map<string, number>();
    for (const p of perf) cost.set(p.channel, (cost.get(p.channel) ?? 0) + p.spentLakh / p.outcomes);
    const avg = [...cost.values()].reduce((a, b) => a + b, 0) / cost.size;
    for (const [ch, c] of cost) {
      const f = Math.max(0.6, Math.min(1.5, avg / c));
      w[ch as Channel] *= f;
      why[ch as Channel].push(f > 1 ? `your campaigns here cost ${Math.round((1 - c / avg) * 100)}% less per result` : `your campaigns here cost ${Math.round((c / avg - 1) * 100)}% more per result`);
    }
    notes.push(`Adjusted using results from ${perf.length} of your past campaigns.`);
  } else {
    notes.push("No campaign results yet, so channel shares use planning benchmarks. They will adapt as you log results.");
  }
  // Always keep a slice for testing new ideas.
  for (const k of CHANNEL_KEYS) w[k] = Math.max(0, w[k]);
  const sum = CHANNEL_KEYS.reduce((a, k) => a + w[k], 0);
  const step = budgetLakh >= 10 ? 0.5 : 0.1;
  const amounts = roundPreservingTotal(CHANNEL_KEYS.map((k) => (w[k] / sum) * budgetLakh), budgetLakh, step);

  // Split each channel across cities by opportunity; awareness leans on gap, conversion on buzz.
  const cityWeight = (c: CityOpportunity) => {
    const b = c.buzz ?? 15;
    if (objective === "awareness") return Math.max(1, c.opportunity);
    if (objective === "conversion") return Math.max(1, c.potential * (0.4 + b / 100));
    return Math.max(1, c.opportunity * 0.6 + c.potential * (b / 100) * 0.6);
  };
  const cw = cities.map(cityWeight);
  const cwSum = cw.reduce((a, b) => a + b, 0) || 1;

  const rows: AllocationRow[] = CHANNEL_KEYS.map((k, i) => {
    const lakh = amounts[i];
    const split = cities.length ? roundPreservingTotal(cw.map((x) => (x / cwSum) * lakh), lakh, step) : [];
    return {
      channel: k, label: CHANNELS[k].label, lakh,
      reachK: Math.round((lakh * 100_000) / CHANNELS[k].cpmRs),
      cities: cities.map((c, j) => ({ city: c.city, lakh: split[j] })).filter((x) => x.lakh > 0),
      why: why[k].join("; ") || "planning benchmark",
    };
  }).filter((r) => r.lakh > 0);

  const cityTotals = cities.map((c) => ({
    city: c.city, segment: c.segment,
    lakh: roundTo(rows.reduce((a, r) => a + (r.cities.find((x) => x.city === c.city)?.lakh ?? 0), 0), 0.01),
  }));
  return { totalLakh: budgetLakh, objective, rows, cityTotals, notes };
}

export type CampaignResult = { id: number; name: string; channel: string; city: string | null; spentLakh: number; outcomes: number };

/**
 * Budget reallocation: move money from campaigns that cost far more per result than the
 * median to the ones that cost far less. Needs at least three campaigns with results.
 */
export function reallocation(results: CampaignResult[]) {
  const live = results.filter((r) => r.spentLakh > 0 && r.outcomes > 0).map((r) => ({ ...r, cpo: r.spentLakh / r.outcomes }));
  if (live.length < 3) return { median: null, moves: [] as { from: string; to: string; lakh: number; reason: string }[] };
  const sorted = [...live].sort((a, b) => a.cpo - b.cpo);
  const median = sorted[Math.floor(sorted.length / 2)].cpo;
  const losers = sorted.filter((r) => r.cpo >= median * 1.5).reverse();
  const winners = sorted.filter((r) => r.cpo <= median * 0.7);
  const moves = losers.slice(0, 3).map((l, i) => {
    const w = winners[i % Math.max(1, winners.length)] ?? sorted[0];
    const lakh = Math.max(0.1, Math.round(l.spentLakh * 0.3 * 10) / 10);
    return {
      from: l.name, to: w.name, lakh,
      reason: `${l.name} costs ₹${fmtRs(l.cpo)} per result vs ₹${fmtRs(w.cpo)} for ${w.name} (median ₹${fmtRs(median)}).`,
    };
  });
  return { median, moves };
}

const fmtRs = (lakhPerOutcome: number) => {
  const rs = lakhPerOutcome * 100_000;
  return rs >= 1000 ? `${Math.round(rs).toLocaleString("en-IN")}` : rs.toFixed(rs < 10 ? 2 : 0);
};

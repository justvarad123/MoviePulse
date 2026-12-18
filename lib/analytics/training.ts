// Training: how MoviePulse's engines learn from real outcomes.
//
// Three models are trained from data; each starts from a hand-set prior and moves toward what
// the data shows only as fast as the evidence allows (shrinkage), and a new version is promoted
// only if it predicts held-out outcomes better than the version it replaces.
//
//   channel_benchmarks  cost to reach 1,000 people and reach-to-ticket rate per channel,
//                       from campaigns with spend, impressions and bookings.
//   impact_calibration  how far predicted incremental tickets are from measured ones, from
//                       finished booking tests (difference-in-differences).
//   cos_weights         the City Opportunity Score's five weights, re-fitted so the score ranks
//                       cities in the order tests actually lifted them.
//
// The opening-weekend forecast already recalibrates from entered box office (forecast.ts).

import { BENCHMARKS, COS_WEIGHTS } from "./cage";
import {
  fitCauseWeights, fitLegsMultiple, fitRisk, flopRisk, logLoss, precisionAt3, RISK_PRIOR,
  type CauseFeedback, type CauseWeights, type RiskModel, type RiskSample,
} from "./autopsy";

export type ChannelKey = keyof typeof BENCHMARKS;
export type Benchmarks = Partial<Record<string, { cpmReach: number; toTicket: number }>>;
export type CosWeights = { A: number; D: number; I: number; C: number; R: number };

export const MODEL_INFO = {
  channel_benchmarks: { label: "Channel benchmarks", what: "Cost to reach 1,000 people and the share who book, per channel", from: "Campaigns with spend, impressions and bookings logged", min: 3 },
  impact_calibration: { label: "Impact calibration", what: "Scales predicted extra tickets to match what tests measured", from: "Finished tests measured on bookings", min: 3 },
  cos_weights: { label: "City Opportunity Score weights", what: "How much each part of the score counts", from: "Finished tests, with the city's score saved when the test was set up", min: 8 },
  cause_weights: { label: "Flop cause weights", what: "How much each possible cause of a flop counts in the Box Office Autopsy", from: "Autopsies where the producer confirmed or rejected the causes", min: 5 },
  flop_risk: { label: "Flop-risk early warning", what: "How strongly each pre-release signal predicts a film losing money", from: "Autopsied films: their pre-release signals and whether they recovered their cost", min: 8 },
  legs_multiple: { label: "Normal run length", what: "Lifetime gross ÷ opening weekend for a normal run, per language", from: "Finished theatrical runs with daily box office", min: 3 },
} as const;
export type ModelName = keyof typeof MODEL_INFO;

/** Average frequency: people reached ≈ impressions ÷ 3 for paid social and video. */
export const FREQUENCY = 3;
const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

export type Evaluation = { samples: number; producers: number; before: number | null; after: number | null; improved: boolean; note: string };

// ---- 1. Channel benchmarks -------------------------------------------------------------------

export type CampaignOutcome = { campaignId: number; userId: string; channel: string; spentLakh: number; impressions: number; bookings: number };

const priorOf = (channel: string) => BENCHMARKS[channel as ChannelKey];

/**
 * Empirical-Bayes update of each channel's two numbers. A channel's prior counts as `k`
 * campaigns' worth of evidence, so three campaigns move it a little and thirty move it a lot.
 * Rates are combined on spend-weighted totals, so one tiny campaign can't swing them.
 */
export function fitBenchmarks(rows: CampaignOutcome[], k = 5): Benchmarks {
  const out: Benchmarks = {};
  const by = new Map<string, CampaignOutcome[]>();
  for (const r of rows) if (priorOf(r.channel) && r.channel !== "distribution" && r.spentLakh > 0 && r.impressions > 0) by.set(r.channel, [...(by.get(r.channel) ?? []), r]);
  for (const [channel, list] of by) {
    const p = priorOf(channel)!;
    const n = list.length;
    const spend = list.reduce((a, r) => a + r.spentLakh * 100_000, 0);
    const reach = list.reduce((a, r) => a + r.impressions / FREQUENCY, 0);
    const bookings = list.reduce((a, r) => a + r.bookings, 0);
    const cpmObs = (spend / reach) * 1000;
    const rateObs = bookings / reach;
    // Shrink on the log scale for cost (it varies by orders of magnitude), linearly for the rate.
    const cpm = Math.exp((k * Math.log(p.cpmReach) + n * Math.log(cpmObs)) / (k + n));
    const toTicket = (k * p.toTicket + n * rateObs) / (k + n);
    out[channel] = { cpmReach: Math.round(cpm), toTicket: round(Math.max(0.00005, Math.min(0.1, toTicket)), 5) };
  }
  return out;
}

const bookingsPredicted = (r: CampaignOutcome, b: { cpmReach: number; toTicket: number }) => ((r.spentLakh * 100_000) / b.cpmReach) * 1000 * b.toTicket;

/**
 * Leave-one-out: predict each campaign's bookings from benchmarks trained without it, and
 * compare the typical error (median absolute log error) with the prior's.
 */
export function evaluateBenchmarks(rows: CampaignOutcome[], k = 5): Evaluation {
  const usable = rows.filter((r) => priorOf(r.channel) && r.channel !== "distribution" && r.spentLakh > 0 && r.impressions > 0);
  const producers = new Set(usable.map((r) => r.userId)).size;
  if (usable.length < MODEL_INFO.channel_benchmarks.min) return { samples: usable.length, producers, before: null, after: null, improved: false, note: `Needs at least ${MODEL_INFO.channel_benchmarks.min} campaigns with spend, impressions and bookings.` };
  const err = (pred: number, actual: number) => Math.abs(Math.log((pred + 1) / (actual + 1)));
  const before: number[] = [], after: number[] = [];
  for (const r of usable) {
    const rest = usable.filter((x) => x.campaignId !== r.campaignId);
    const fitted = fitBenchmarks(rest, k)[r.channel] ?? priorOf(r.channel)!;
    before.push(err(bookingsPredicted(r, priorOf(r.channel)!), r.bookings));
    after.push(err(bookingsPredicted(r, fitted), r.bookings));
  }
  const b = median(before), a = median(after);
  return { samples: usable.length, producers, before: round(b, 3), after: round(a, 3), improved: a <= b, note: "Median error in predicted bookings per campaign (log scale; lower is better), leave-one-out." };
}

// ---- 2. Impact calibration -------------------------------------------------------------------

export type TestOutcome = { id: number; userId: string; predictedMid: number; measuredTickets: number };

/** Ratio of measured to predicted incremental tickets, shrunk toward 1 with `k` tests' weight, clamped. */
export function fitImpactCalibration(tests: TestOutcome[], k = 3): number {
  const usable = tests.filter((t) => t.predictedMid > 0);
  if (!usable.length) return 1;
  const ratio = usable.reduce((a, t) => a + Math.max(0, t.measuredTickets), 0) / usable.reduce((a, t) => a + t.predictedMid, 0);
  const n = usable.length;
  return round(Math.max(0.25, Math.min(4, (k * 1 + n * ratio) / (k + n))), 3);
}

export function evaluateImpact(tests: TestOutcome[], k = 3): Evaluation {
  const usable = tests.filter((t) => t.predictedMid > 0);
  const producers = new Set(usable.map((t) => t.userId)).size;
  if (usable.length < MODEL_INFO.impact_calibration.min) return { samples: usable.length, producers, before: null, after: null, improved: false, note: `Needs at least ${MODEL_INFO.impact_calibration.min} finished booking tests.` };
  const err = (p: number, a: number) => Math.abs(Math.log((p + 1) / (Math.max(0, a) + 1)));
  const before = usable.map((t) => err(t.predictedMid, t.measuredTickets));
  const after = usable.map((t) => err(t.predictedMid * fitImpactCalibration(usable.filter((x) => x.id !== t.id), k), t.measuredTickets));
  const b = median(before), a = median(after);
  return { samples: usable.length, producers, before: round(b, 3), after: round(a, 3), improved: a <= b, note: "Median error between predicted and measured extra tickets (log scale), leave-one-out." };
}

// ---- 3. City Opportunity Score weights --------------------------------------------------------

export type CosSample = { id: number; userId: string; parts: CosWeights; liftPct: number };
const KEYS = ["A", "D", "I", "C", "R"] as const;

/**
 * Non-negative least squares on the five parts (scaled 0–1) against measured lift, by projected
 * gradient descent, then normalised to sum to 1 and blended with the prior (`k` tests' weight).
 * Small and transparent on purpose: five numbers a producer can read.
 */
export function fitCosWeights(samples: CosSample[], k = 10): CosWeights {
  const prior = { ...COS_WEIGHTS } as CosWeights;
  if (samples.length < 2) return prior;
  const X = samples.map((s) => KEYS.map((key) => s.parts[key] / 100));
  const ys = samples.map((s) => s.liftPct);
  const yMean = ys.reduce((a, b) => a + b, 0) / ys.length;
  const y = ys.map((v) => v - yMean);
  const xMean = KEYS.map((_, j) => X.reduce((a, r) => a + r[j], 0) / X.length);
  const Xc = X.map((r) => r.map((v, j) => v - xMean[j]));
  let w = KEYS.map((key) => prior[key]);
  for (let it = 0; it < 4000; it++) {
    const grad = KEYS.map(() => 0);
    for (let i = 0; i < Xc.length; i++) {
      const err = Xc[i].reduce((a, v, j) => a + v * w[j], 0) - y[i];
      for (let j = 0; j < KEYS.length; j++) grad[j] += (2 * err * Xc[i][j]) / Xc.length;
    }
    w = w.map((v, j) => Math.max(0, v - 0.5 * grad[j]));
  }
  const sum = w.reduce((a, b) => a + b, 0);
  const fitted = sum > 0 ? w.map((v) => v / sum) : KEYS.map((key) => prior[key]);
  const n = samples.length;
  const blended = KEYS.map((key, j) => (k * prior[key] + n * fitted[j]) / (k + n));
  const total = blended.reduce((a, b) => a + b, 0);
  return Object.fromEntries(KEYS.map((key, j) => [key, round(blended[j] / total, 3)])) as CosWeights;
}

export const cosScore = (parts: CosWeights, w: CosWeights) => KEYS.reduce((a, key) => a + w[key] * parts[key], 0);

/** Spearman rank correlation between score and lift: does a higher score mean a bigger lift? */
export function rankCorrelation(xs: number[], ys: number[]): number {
  const rank = (v: number[]) => { const o = v.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]); const r = Array(v.length).fill(0); o.forEach(([, i], k) => (r[i] = k)); return r; };
  const rx = rank(xs), ry = rank(ys), n = xs.length;
  if (n < 2) return 0;
  const d2 = rx.reduce((a, r, i) => a + (r - ry[i]) ** 2, 0);
  return round(1 - (6 * d2) / (n * (n * n - 1)), 3);
}

export function evaluateCos(samples: CosSample[], k = 10): Evaluation {
  const producers = new Set(samples.map((s) => s.userId)).size;
  if (samples.length < MODEL_INFO.cos_weights.min) return { samples: samples.length, producers, before: null, after: null, improved: false, note: `Needs at least ${MODEL_INFO.cos_weights.min} finished tests.` };
  const prior = { ...COS_WEIGHTS } as CosWeights;
  const lifts = samples.map((s) => s.liftPct);
  const before = rankCorrelation(samples.map((s) => cosScore(s.parts, prior)), lifts);
  // Leave-one-out scores: each test scored with weights fitted on the others.
  const loo = samples.map((s) => cosScore(s.parts, fitCosWeights(samples.filter((x) => x.id !== s.id), k)));
  const after = rankCorrelation(loo, lifts);
  return { samples: samples.length, producers, before, after, improved: after >= before, note: "Rank correlation between the score and measured lift (higher is better), leave-one-out." };
}

// ---- shared ----------------------------------------------------------------------------------

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}

/** Pooled (shared) models only use a parameter when at least this many producers contributed to it. */
export const MIN_PRODUCERS_POOLED = 3;

/** Drop channels that fewer than MIN_PRODUCERS_POOLED producers contributed to. */
export function pooledOnly(rows: CampaignOutcome[]): CampaignOutcome[] {
  const who = new Map<string, Set<string>>();
  for (const r of rows) who.set(r.channel, (who.get(r.channel) ?? new Set()).add(r.userId));
  return rows.filter((r) => (who.get(r.channel)?.size ?? 0) >= MIN_PRODUCERS_POOLED);
}

// ---- 4. Flop cause weights (Box Office Autopsy) ---------------------------------------------

/**
 * Leave-one-autopsy-out: weights fitted without an autopsy should put the causes its producer
 * confirmed into its top 3 at least as often as equal weights do.
 */
export function evaluateCauseWeights(fb: CauseFeedback[]): Evaluation {
  const autopsies = new Set(fb.map((f) => f.autopsyId));
  const producers = new Set(fb.map((f) => f.userId)).size;
  if (autopsies.size < MODEL_INFO.cause_weights.min) return { samples: autopsies.size, producers, before: null, after: null, improved: false, note: `Needs at least ${MODEL_INFO.cause_weights.min} autopsies with confirmed or rejected causes.` };
  const before = precisionAt3(fb, () => ({}));
  const after = precisionAt3(fb, (id) => fitCauseWeights(fb.filter((f) => f.autopsyId !== id)));
  return { samples: autopsies.size, producers, before, after, improved: (after ?? 0) >= (before ?? 0), note: "Share of producer-confirmed causes in each autopsy's top 3 (higher is better), leave-one-out." };
}
export const fitCauses = (fb: CauseFeedback[]): CauseWeights => fitCauseWeights(fb);

// ---- 5. Flop-risk early warning ------------------------------------------------------------

export function evaluateRisk(samples: RiskSample[]): Evaluation {
  const producers = new Set(samples.map((s) => s.userId)).size;
  if (samples.length < MODEL_INFO.flop_risk.min) return { samples: samples.length, producers, before: null, after: null, improved: false, note: `Needs at least ${MODEL_INFO.flop_risk.min} autopsied films.` };
  const before = samples.reduce((a, s) => a + logLoss(flopRisk(s.features, RISK_PRIOR).probability, s.flop), 0) / samples.length;
  const after = samples.reduce((a, s) => a + logLoss(flopRisk(s.features, fitRisk(samples.filter((x) => x.id !== s.id))).probability, s.flop), 0) / samples.length;
  return { samples: samples.length, producers, before: round(before, 3), after: round(after, 3), improved: after <= before, note: "Average log loss of the flop probability on films left out of training (lower is better)." };
}
export const fitFlopRisk = (samples: RiskSample[]): RiskModel => fitRisk(samples);

// ---- 6. Normal run length per language -----------------------------------------------------

export type RunSample = { id: number; userId: string; language: string; multiple: number };

export function fitLegs(runs: RunSample[], prior: number): Record<string, number> {
  const langs = new Set(runs.map((r) => r.language));
  return Object.fromEntries([...langs].map((l) => [l, fitLegsMultiple(runs.filter((r) => r.language === l), prior)]));
}

export function evaluateLegs(runs: RunSample[], prior: number): Evaluation {
  const producers = new Set(runs.map((r) => r.userId)).size;
  if (runs.length < MODEL_INFO.legs_multiple.min) return { samples: runs.length, producers, before: null, after: null, improved: false, note: `Needs at least ${MODEL_INFO.legs_multiple.min} finished runs.` };
  const err = (p: number, a: number) => Math.abs(Math.log(p / a));
  const before = median(runs.map((r) => err(prior, r.multiple)));
  const after = median(runs.map((r) => err(fitLegs(runs.filter((x) => x.id !== r.id), prior)[r.language] ?? prior, r.multiple)));
  return { samples: runs.length, producers, before: round(before, 3), after: round(after, 3), improved: after <= before, note: "Median error of the predicted lifetime ÷ opening multiple (log scale), leave-one-out." };
}

import { describe, it, expect } from "vitest";
import { BENCHMARKS, COS_WEIGHTS, predictImpact, cityOpportunityScore } from "@/lib/analytics/cage";
import { diagnoseCities, PLAYBOOK, type CityEvidence } from "@/lib/analytics/pull";
import {
  evaluateBenchmarks, evaluateCos, evaluateImpact, fitBenchmarks, fitCosWeights, fitImpactCalibration, pooledOnly, rankCorrelation, FREQUENCY,
  type CampaignOutcome, type CosSample,
} from "@/lib/analytics/training";

// Influencer campaigns that really cost ₹1,400 per 1,000 reached and convert 1.2% of reach.
const truth = { cpmReach: 1400, toTicket: 0.012 };
const camp = (i: number, user = `u${i % 4}`, spent = 1 + (i % 3)): CampaignOutcome => {
  const reach = ((spent * 100_000) / truth.cpmReach) * 1000;
  return { campaignId: i, userId: user, channel: "influencers", spentLakh: spent, impressions: reach * FREQUENCY, bookings: Math.round(reach * truth.toTicket * (0.9 + (i % 3) * 0.1)) };
};

describe("channel benchmarks", () => {
  it("moves toward the observed numbers, more with more campaigns", () => {
    const few = fitBenchmarks([camp(1), camp(2)]).influencers!;
    const many = fitBenchmarks(Array.from({ length: 40 }, (_, i) => camp(i))).influencers!;
    const prior = BENCHMARKS.influencers;
    expect(few.cpmReach).toBeGreaterThan(prior.cpmReach);
    expect(Math.abs(many.cpmReach - truth.cpmReach)).toBeLessThan(Math.abs(few.cpmReach - truth.cpmReach));
    expect(Math.abs(many.toTicket - truth.toTicket)).toBeLessThan(0.002);
  });

  it("ignores campaigns without spend or impressions, and unknown channels", () => {
    const b = fitBenchmarks([{ ...camp(1), impressions: 0 }, { ...camp(2), spentLakh: 0 }, { ...camp(3), channel: "carrier pigeons" }]);
    expect(Object.keys(b)).toEqual([]);
  });

  it("only promotes when held-out bookings are predicted better than the prior", () => {
    const e = evaluateBenchmarks(Array.from({ length: 12 }, (_, i) => camp(i)));
    expect(e.samples).toBe(12);
    expect(e.after!).toBeLessThan(e.before!);
    expect(e.improved).toBe(true);
    expect(evaluateBenchmarks([camp(1)]).improved).toBe(false);
  });

  it("feeds the impact prediction", () => {
    const city = diagnoseCities([{ city: "Pune", tier: 1, potential: 60, ownLanguage: 1, buzz: 20, buzzWeekAgo: null, igShare: null, clicks: null, spendLakh: null, bookingShare: null, showsShare: null, occupancyPct: null, languageMomentum: null }],
      { daysToRelease: 20, genres: ["Action"], language: "hi", panIndia: false, sentimentPositive: 0.6 })[0];
    const base = { tactic: PLAYBOOK.find((t) => t.channel === "influencers")!, city, segmentFit: 0.8, spendLakh: 2, daysToRelease: 20, contributionPerTicket: 76, cityPopulationLakh: 100 };
    const start = predictImpact(base);
    const trained = predictImpact({ ...base, models: { benchmarks: { influencers: truth }, calibration: 0.5 } });
    expect(trained.tickets.mid).not.toBe(start.tickets.mid);
    expect(trained.assumptions.join(" ")).toMatch(/trained on campaign results/);
    expect(trained.assumptions.join(" ")).toMatch(/×0.5/);
  });

  it("pools a channel only when enough producers contributed", () => {
    const rows = [camp(1, "a"), camp(2, "b"), { ...camp(3, "a"), channel: "youtube" }, camp(4, "c")];
    expect(pooledOnly(rows).map((r) => r.channel)).toEqual(["influencers", "influencers", "influencers"]);
  });
});

describe("impact calibration", () => {
  it("learns that predictions run high, shrunk toward 1 and clamped", () => {
    const tests = Array.from({ length: 6 }, (_, i) => ({ id: i, userId: "u", predictedMid: 1000, measuredTickets: 400 }));
    const c = fitImpactCalibration(tests);
    expect(c).toBeLessThan(1);
    expect(c).toBeGreaterThan(0.4);
    expect(fitImpactCalibration([{ id: 1, userId: "u", predictedMid: 10, measuredTickets: 10_000 }])).toBeLessThanOrEqual(4);
    expect(evaluateImpact(tests).improved).toBe(true);
  });
});

describe("City Opportunity Score weights", () => {
  // Lift is really driven by conversion potential (C), not addressable size (A).
  const samples: CosSample[] = Array.from({ length: 24 }, (_, i) => {
    const parts = { A: (i * 37) % 100, D: (i * 53) % 100, I: (i * 29) % 100, C: (i * 61) % 100, R: (i * 17) % 100 };
    return { id: i, userId: `u${i % 3}`, parts, liftPct: parts.C * 0.6 + (i % 5) };
  });

  it("shifts weight toward the part that predicts lift, and keeps weights summing to 1", () => {
    const w = fitCosWeights(samples);
    expect(w.C).toBeGreaterThan(COS_WEIGHTS.C);
    expect(w.A).toBeLessThan(COS_WEIGHTS.A);
    expect(Object.values(w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
    expect(Object.values(w).every((v) => v >= 0)).toBe(true);
  });

  it("ranks held-out tests better than the starting weights", () => {
    const e = evaluateCos(samples);
    expect(e.after!).toBeGreaterThan(e.before!);
    expect(e.improved).toBe(true);
    expect(evaluateCos(samples.slice(0, 3)).note).toMatch(/at least 8/);
  });

  it("is used by the score", () => {
    const e: CityEvidence = { city: "Pune", tier: 1, potential: 80, ownLanguage: 1, buzz: 20, buzzWeekAgo: null, igShare: null, clicks: null, spendLakh: null, bookingShare: null, showsShare: null, occupancyPct: null, languageMomentum: null };
    const film = { daysToRelease: 20, genres: ["Action"], language: "hi", panIndia: false, sentimentPositive: 0.6 };
    const d = diagnoseCities([e], film)[0];
    const a = cityOpportunityScore(e, d, film, null, 20);
    const b = cityOpportunityScore(e, d, film, null, 20, { A: 1, D: 0, I: 0, C: 0, R: 0 });
    expect(b.raw).toBe(a.parts.A);
  });

  it("rank correlation is 1 for the same order and -1 for the reverse", () => {
    expect(rankCorrelation([1, 2, 3], [10, 20, 30])).toBe(1);
    expect(rankCorrelation([1, 2, 3], [30, 20, 10])).toBe(-1);
  });
});

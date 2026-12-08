import { describe, it, expect } from "vitest";
import { diagnoseCities, PLAYBOOK, type CityEvidence, type FilmContext } from "@/lib/analytics/pull";
import {
  audienceGaps, campaignOptions, cityOpportunityScore, diffInDiff, learnFromTests, nextRupee, predictImpact, reachFor, segmentFit, suggestControl,
} from "@/lib/analytics/cage";

const ev = (city: string, over: Partial<CityEvidence> = {}): CityEvidence => ({
  city, tier: 1, potential: 80, ownLanguage: 1, buzz: null, buzzWeekAgo: null, igShare: null, clicks: null, spendLakh: null,
  bookingShare: null, showsShare: null, occupancyPct: null, languageMomentum: null, ...over,
});
const film: FilmContext = { daysToRelease: 20, genres: ["Action", "Drama"], language: "hi", panIndia: false, sentimentPositive: 0.6 };
const diag = (e: CityEvidence[], f: Partial<FilmContext> = {}) => diagnoseCities(e, { ...film, ...f });
const tactic = (id: string) => PLAYBOOK.find((t) => t.id === id)!;

describe("City Opportunity Score", () => {
  it("ranks a big unreached market above a small one, and low buzz alone isn't opportunity", () => {
    const cities = [ev("Mumbai", { buzz: 20 }), ev("Nashik", { potential: 15, buzz: 10, tier: 2 })];
    const [m, n] = diag(cities);
    const mm = cityOpportunityScore(cities[0], m.city === "Mumbai" ? m : n, film, null, 50);
    const nn = cityOpportunityScore(cities[1], m.city === "Nashik" ? m : n, film, null, 10);
    expect(mm.score).toBeGreaterThan(nn.score);
    expect(Object.keys(mm.parts)).toEqual(["A", "D", "I", "C", "R"]);
  });

  it("is held back by too few shows and by competing releases", () => {
    const e = ev("Pune", { buzz: 30, showsShare: 5 });
    const d = diag([e])[0];
    const free = cityOpportunityScore(ev("Pune", { buzz: 30 }), d, film, null, 20);
    const held = cityOpportunityScore(e, d, film, { pressure: 1, clashes: ["Rival"] }, 20);
    expect(held.score).toBeLessThan(free.score);
    expect(held.constraints.join(" ")).toMatch(/shows/);
    expect(held.constraints.join(" ")).toMatch(/Rival/);
  });

  it("all but rules out a city with a weak reception", () => {
    const e = ev("Pune", { buzz: 40, occupancyPct: 12 });
    const d = diag([e], { daysToRelease: -3, sentimentPositive: 0.2 })[0];
    expect(d.diagnosis).toBe("weak_reception");
    expect(cityOpportunityScore(e, d, film, null, 20).band).toBe("Low");
  });
});

describe("audience gaps", () => {
  it("finds families as the gap when young Instagram audiences engage but search is weak", () => {
    const e = ev("Pune", { buzz: 25, igShare: 30 });
    const d = diag([e])[0];
    const gaps = audienceGaps(e, d, { ...film, genres: ["Family", "Comedy"] }, "mr", 20);
    expect(gaps.find((g) => g.segment === "youth")!.status).toBe("engaged");
    expect(gaps.find((g) => g.segment === "family")!.status).toBe("low_awareness");
    expect(gaps[0].segment).toBe("family");
  });

  it("only includes the local-language audience where the city speaks another language, and says when it can't measure", () => {
    const e = ev("Pune");
    const d = diag([e])[0];
    expect(audienceGaps(e, d, film, "hi", 20).some((g) => g.segment === "regional")).toBe(false);
    const reg = audienceGaps(e, d, film, "mr", 20).find((g) => g.segment === "regional")!;
    expect(reg.status).toBe("not_measured");
  });

  it("scores segment fit from genre", () => {
    expect(segmentFit({ genres: ["Family", "Animation"], language: "hi" }, null, 1).family).toBeGreaterThan(segmentFit({ genres: ["Horror"], language: "hi" }, null, 1).family);
  });
});

describe("impact prediction", () => {
  const city = diag([ev("Pune", { buzz: 20 })])[0];
  const base = { tactic: tactic("local_creators"), city, segmentFit: 0.8, daysToRelease: 20, contributionPerTicket: 70, cityPopulationLakh: 100 };

  it("reach saturates: doubling spend less than doubles reach", () => {
    expect(reachFor(20, 500, 1_000_000)).toBeLessThan(2 * reachFor(10, 500, 1_000_000));
    expect(reachFor(1000, 500, 1_000_000)).toBeLessThanOrEqual(1_000_000);
  });

  it("gives a range around the estimate, widest at low confidence, and lists its assumptions", () => {
    const i = predictImpact({ ...base, spendLakh: 3 });
    expect(i.tickets.low).toBeLessThan(i.tickets.mid);
    expect(i.tickets.high).toBeGreaterThan(i.tickets.mid);
    expect(i.assumptions.length).toBe(3);
    expect(i.valueLakh.mid).toBeCloseTo((i.tickets.mid * 70) / 100_000, 1);
  });

  it("predicts nothing for a pre-release tactic after release", () => {
    expect(predictImpact({ ...base, spendLakh: 3, daysToRelease: -2 }).tickets.mid).toBe(0);
  });

  it("ranks options by return per rupee and fills every field a producer needs", () => {
    const e = ev("Pune", { buzz: 20 });
    const gaps = audienceGaps(e, city, film, "mr", 20);
    const opts = campaignOptions({ city, gaps, film, learned: new Map(), contributionPerTicket: 70, cityPopulationLakh: 100, problem: "x" });
    expect(opts.length).toBeGreaterThan(0);
    for (let i = 1; i < opts.length; i++) expect(opts[i - 1].impact.returnPerRupee).toBeGreaterThanOrEqual(opts[i].impact.returnPerRupee);
    for (const o of opts) for (const k of ["problem", "why", "metric", "measure", "objective"] as const) expect(o[k]).toBeTruthy();
  });
});

describe("next ₹50,000", () => {
  it("prefers an unfunded option over one that is already heavily funded", () => {
    const city = diag([ev("Pune", { buzz: 20 })])[0];
    const r = nextRupee([
      { key: "A", city, tactic: tactic("retargeting"), segmentFit: 0.8, plannedLakh: 60 },
      { key: "B", city, tactic: tactic("retargeting"), segmentFit: 0.8, plannedLakh: 1 },
    ], { film, learned: new Map(), contributionPerTicket: 70, population: () => 100 });
    expect(r[0].key).toBe("B");
  });
});

describe("incrementality tests", () => {
  const days = (from: number, n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => ({ day: `2026-11-${String(from + i).padStart(2, "0")}`, value: f(i) }));

  it("credits a lift that beats the normal gap between the cities", () => {
    const test = [...days(1, 14, (i) => 30 + (i % 2)), ...days(15, 7, () => 50)];
    const control = [...days(1, 14, (i) => 28 + (i % 2)), ...days(15, 7, () => 29)];
    const r = diffInDiff(test, control, "2026-11-15", "2026-11-21", "2026-11-30");
    expect(r.verdict).toBe("worked");
    expect(r.lift).toBeGreaterThan(15);
  });

  it("doesn't credit the campaign when both cities rose together", () => {
    const test = [...days(1, 14, () => 30), ...days(15, 7, () => 50)];
    const control = [...days(1, 14, () => 28), ...days(15, 7, () => 48)];
    expect(diffInDiff(test, control, "2026-11-15", "2026-11-21", "2026-11-30").verdict).toBe("no_effect");
  });

  it("waits for a baseline and for enough campaign days", () => {
    expect(diffInDiff(days(14, 3, () => 1), days(14, 3, () => 1), "2026-11-15", "2026-11-21", "2026-11-30").verdict).toBe("no_data");
    expect(diffInDiff(days(1, 15, () => 1), days(1, 15, () => 1), "2026-11-14", "2026-11-21", "2026-11-15").verdict).toBe("too_early");
  });

  it("picks the most similar free city as control", () => {
    const pune = ev("Pune", { potential: 50, buzz: 20 });
    const c = suggestControl(pune, [pune, ev("Mumbai", { potential: 100 }), ev("Ahmedabad", { potential: 45, buzz: 22 }), ev("Indore", { tier: 2, potential: 50 })], new Set());
    expect(c?.city).toBe("Ahmedabad");
    expect(suggestControl(pune, [pune], new Set())).toBeNull();
  });

  it("learns channel weights from test outcomes, ignoring unfinished tests", () => {
    const l = learnFromTests([
      { channel: "influencers", verdict: "worked" }, { channel: "influencers", verdict: "worked" },
      { channel: "outdoor", verdict: "no_effect" }, { channel: "outdoor", verdict: "too_early" },
    ]);
    expect(l.get("influencers")!.multiplier).toBeGreaterThan(1);
    expect(l.get("outdoor")!.tests).toBe(1);
    expect(l.get("outdoor")!.multiplier).toBeLessThan(1);
  });
});

import { describe, it, expect } from "vitest";
import { DEFAULT_TERMS } from "@/lib/analytics/finance";
import {
  autopsy, fitCauseWeights, fitLegsMultiple, fitRisk, flopRisk, logLoss, precisionAt3, RISK_PRIOR, runShareByDay, splitShortfall, verdictLabel,
  type AutopsyInput, type RiskSample,
} from "@/lib/analytics/autopsy";

// A Friday release, three days of opening weekend, then a run.
const days = (start: string, grosses: number[]) =>
  grosses.map((g, i) => ({ day: new Date(Date.parse(start + "T00:00:00Z") + i * 86_400_000).toISOString().slice(0, 10), grossCr: g }));

const base = (over: Partial<AutopsyInput> = {}): AutopsyInput => ({
  film: { title: "Test Film", language: "te", releaseDate: "2026-10-02", panIndia: false },
  today: "2026-12-01",
  money: { investmentCr: 60, marketingCr: 8, nonTheatricalCr: 20, terms: DEFAULT_TERMS },
  box: days("2026-10-02", [4, 5, 5, 1.5, 1.2, 1, 0.9, ...Array(30).fill(0.3)]),
  forecastOpeningCr: 15,
  prerelease: { trailerViews: 20_000_000, peerMedianViews: 20_000_000, buzzTrendPct: 0, trailerSentiment: 0.6, pulse: 60, castPull: 60 },
  post: { sentiment: 0.6, occupancyW1: 45, occupancyW2: 30, showsChangePct: -20 },
  release: { pressure: 0, clashesBefore: [], clashesAfter: [], season: null },
  cities: [],
  spend: [],
  ...over,
});

describe("verdict", () => {
  it("labels recovery bands", () => {
    expect(verdictLabel(2.1)).toBe("Blockbuster");
    expect(verdictLabel(1.05)).toBe("Recovered");
    expect(verdictLabel(0.5)).toBe("Flop");
    expect(verdictLabel(0.2)).toBe("Disaster");
  });

  it("projects the lifetime while the film is still running, and not after", () => {
    expect(runShareByDay(7, DEFAULT_TERMS)).toBeCloseTo(0.55, 2);
    expect(runShareByDay(60, DEFAULT_TERMS)).toBe(1);
    const running = autopsy(base({ today: "2026-10-08", box: days("2026-10-02", [4, 5, 5, 1.5, 1.2, 1, 0.9]) })).verdict;
    expect(running.projected).toBe(true);
    expect(running.lifetimeGrossCr).toBeGreaterThan(running.grossSoFarCr);
    const done = autopsy(base()).verdict;
    expect(done.projected).toBe(false);
    expect(done.lifetimeGrossCr).toBeCloseTo(done.grossSoFarCr, 1);
  });

  it("counts non-theatrical deals toward recovery", () => {
    const a = autopsy(base()).verdict;
    const b = autopsy(base({ money: { ...base().money, nonTheatricalCr: 50 } })).verdict;
    expect(b.recoveryPct).toBeGreaterThan(a.recoveryPct);
  });
});

describe("shortfall split", () => {
  it("splits the gap exactly into budget, opening and hold", () => {
    const s = splitShortfall({ grossNeededCr: 100, openingCr: 10, multiple: 2, lifetimeGrossCr: 20 }, 20, 2.5)!;
    // needed opening 40 vs forecast 20 (economics), forecast 20 vs actual 10 (opening), 2.5 vs 2 (hold)
    expect(s.gap.economics).toBeCloseTo(Math.log(2), 2);
    expect(s.gap.opening).toBeCloseTo(Math.log(2), 2);
    expect(s.gap.hold).toBeCloseTo(Math.log(1.25), 2);
    expect(s.sharePct.economics + s.sharePct.opening + s.sharePct.hold).toBe(100);
  });

  it("puts a film that opened to its forecast but collapsed in the hold bucket", () => {
    const s = splitShortfall({ grossNeededCr: 50, openingCr: 15, multiple: 1.4, lifetimeGrossCr: 21 }, 15, 2.8)!;
    expect(s.sharePct.hold).toBeGreaterThan(s.sharePct.opening);
    expect(s.gap.opening).toBe(0);
  });
});

describe("causes", () => {
  it("blames word of mouth when the opening was fine and the film fell off", () => {
    const a = autopsy(base({
      box: days("2026-10-02", [6, 6, 5, 0.6, 0.4, 0.3, 0.2, 0.2, 0.1]),
      post: { sentiment: 0.25, occupancyW1: 50, occupancyW2: 12, showsChangePct: -60 },
    }));
    expect(a.isFlop).toBe(true);
    expect(a.causes[0].key).toBe("bad_word_of_mouth");
    expect(a.causes[0].confidence).not.toBe("low");
    expect(a.causes[0].next[0].tactic).toBe("fan_screenings");
    // Shows were cut, but occupancy had collapsed: that's a reception problem, not a supply one.
    expect(a.causes.some((c) => c.key === "shows_cut")).toBe(false);
  });

  it("blames awareness, a clash and an early peak when the opening missed its forecast", () => {
    const a = autopsy(base({
      box: days("2026-10-02", [1, 1.5, 1.5, 0.5, 0.4, 0.4, 0.3, ...Array(20).fill(0.15)]),
      prerelease: { trailerViews: 4_000_000, peerMedianViews: 20_000_000, buzzTrendPct: -40, trailerSentiment: 0.6, pulse: 25, castPull: 60 },
      release: { pressure: 1.1, clashesBefore: ["Big Rival"], clashesAfter: [], season: null },
    }));
    const keys = a.causes.slice(0, 3).map((c) => c.key);
    expect(keys).toContain("low_awareness");
    expect(a.causes.find((c) => c.key === "release_clash")!.evidence.join(" ")).toMatch(/Big Rival/);
    expect(a.causes.every((c) => c.bucket !== "hold" || c.lossSharePct <= a.split!.sharePct.hold)).toBe(true);
  });

  it("finds an oversized budget when even the forecast couldn't recover it", () => {
    const a = autopsy(base({ money: { investmentCr: 200, marketingCr: 20, nonTheatricalCr: 10, terms: DEFAULT_TERMS }, forecastOpeningCr: 14 }));
    const b = a.causes.find((c) => c.key === "budget_too_high")!;
    expect(b.bucket).toBe("economics");
    expect(b.lossSharePct).toBeGreaterThan(20);
    expect(a.causes.some((c) => c.key === "rights_unsold")).toBe(true);
  });

  it("flags marketing spent in hot or disliked cities, and attributes the loss in rupees", () => {
    const a = autopsy(base({
      box: days("2026-10-02", [1, 1, 1, 0.3, 0.3, 0.3, 0.3]),
      spend: [{ city: "Hyderabad", lakh: 40, diagnosis: "momentum" }, { city: "Pune", lakh: 10, diagnosis: "unaware" }],
    }));
    const c = a.causes.find((x) => x.key === "spend_misallocated")!;
    expect(c.evidence[0]).toMatch(/₹40 lakh of ₹50 lakh/);
    const total = a.causes.reduce((s, x) => s + x.lossCr, 0);
    expect(total).toBeLessThanOrEqual(-a.verdict.profitCr + 0.05);
  });

  it("reports the part it can't explain instead of guessing, and lists missing data", () => {
    const a = autopsy(base({
      box: days("2026-10-02", [1, 1, 1, 0.3]),
      prerelease: { trailerViews: null, peerMedianViews: null, buzzTrendPct: null, trailerSentiment: null, pulse: null, castPull: null },
      post: { sentiment: null, occupancyW1: null, occupancyW2: null, showsChangePct: null },
    }));
    expect(a.unexplained.length).toBeGreaterThan(0);
    expect(a.missing.join(" ")).toMatch(/occupancy/);
  });

  it("lets learned weights shift the loss between causes", () => {
    const input = base({
      box: days("2026-10-02", [1, 1.5, 1.5, 0.5, 0.4, 0.4, 0.3]),
      prerelease: { trailerViews: 5_000_000, peerMedianViews: 20_000_000, buzzTrendPct: -45, trailerSentiment: 0.6, pulse: 50, castPull: 60 },
    });
    const plain = autopsy(input).causes.find((c) => c.key === "interest_faded")!;
    const tuned = autopsy(input, { interest_faded: 1.6, low_awareness: 0.5 }).causes.find((c) => c.key === "interest_faded")!;
    expect(tuned.lossSharePct).toBeGreaterThan(plain.lossSharePct);
  });
});

describe("flop-risk early warning", () => {
  const risky = { reach: 1.5, trailer: 0.25, fading: 0.4, clash: 1, budget: 0.7, cast: 0.5, marketing: 0.06 };
  const safe = { reach: -0.5, trailer: -0.2, fading: -0.2, clash: 0, budget: -0.5, cast: -0.4, marketing: -0.05 };

  it("ranks a weak, clashing, over-budget film as high risk and names the drivers", () => {
    const r = flopRisk(risky);
    expect(r.band).toBe("High");
    expect(r.drivers[0].contribution).toBeGreaterThan(0);
    expect(flopRisk(safe).band).toBe("Low");
  });

  it("learns from outcomes: a feature that never preceded a flop loses weight", () => {
    const samples: RiskSample[] = [];
    for (let i = 0; i < 20; i++) {
      // Half the films clashed, independently of outcome; only films with weak reach flopped.
      samples.push({ id: i, userId: "u", features: { ...safe, clash: i % 4 < 2 ? 1 : 0, reach: i % 2 ? 1.5 : -0.5 }, flop: i % 2 === 1 });
    }
    const m = fitRisk(samples);
    expect(m.coef.clash).toBeLessThan(RISK_PRIOR.coef.clash);
    expect(m.coef.reach).toBeGreaterThan(RISK_PRIOR.coef.reach);
    const before = samples.reduce((a, s) => a + logLoss(flopRisk(s.features).probability, s.flop), 0);
    const after = samples.reduce((a, s) => a + logLoss(flopRisk(s.features, m).probability, s.flop), 0);
    expect(after).toBeLessThan(before);
  });
});

describe("learning from producers", () => {
  it("raises causes producers confirm and lowers ones they reject, gradually", () => {
    const fb = [
      ...Array.from({ length: 6 }, (_, i) => ({ autopsyId: i, userId: "u", key: "interest_faded" as const, strength: 0.5, confirmed: true })),
      ...Array.from({ length: 6 }, (_, i) => ({ autopsyId: i, userId: "u", key: "weak_cast_pull" as const, strength: 0.6, confirmed: false })),
    ];
    const w = fitCauseWeights(fb);
    expect(w.interest_faded!).toBeGreaterThan(1);
    expect(w.weak_cast_pull!).toBeLessThan(1);
    expect(fitCauseWeights(fb.slice(0, 1)).interest_faded!).toBeLessThan(w.interest_faded!);
    expect(precisionAt3(fb, () => w)).toBeGreaterThanOrEqual(precisionAt3(fb, () => ({}))!);
  });

  it("learns the normal run length from finished films", () => {
    expect(fitLegsMultiple([], 2.8)).toBe(2.8);
    const short = fitLegsMultiple(Array(12).fill({ multiple: 2 }), 2.8);
    expect(short).toBeLessThan(2.8);
    expect(short).toBeGreaterThan(2);
  });
});

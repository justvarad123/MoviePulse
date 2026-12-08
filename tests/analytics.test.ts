import { describe, it, expect } from "vitest";
import { classify, sentimentSplit } from "@/lib/analytics/sentiment";
import { reactionCurve } from "@/lib/analytics/reaction";
import { pulseScore, viewsPerDay } from "@/lib/analytics/scoring";
import { forecastOpening, calibrate, openingWeekendDays } from "@/lib/analytics/forecast";

describe("sentiment", () => {
  it("reads English, Hinglish and emoji", () => {
    expect(classify("This looks amazing, blockbuster loading")).toBe("positive");
    expect(classify("zabardast trailer 🔥🔥")).toBe("positive");
    expect(classify("bakwas copy of a Korean film, flop")).toBe("negative");
    expect(classify("Looks average, story seems predictable")).toBe("negative");
    expect(classify("The VFX looks cheap honestly")).toBe("negative");
    expect(classify("release date kab hai")).toBe("neutral");
  });
  it("returns percentages that add to 100", () => {
    const s = sentimentSplit([
      { text: "goosebumps 🔥", likes: 900 },
      { text: "boring", likes: 2 },
      { text: "who is the music director", likes: 0 },
    ])!;
    expect(s.positive + s.neutral + s.negative).toBe(100);
    expect(s.positive).toBeGreaterThan(s.negative);
  });
  it("handles no comments", () => expect(sentimentSplit([])).toBeNull());
});

describe("reaction curve", () => {
  const comments = [
    { text: "1:40 the hook step!!!", likes: 500 },
    { text: "1:41 goosebumps", likes: 120 },
    { text: "1:39 song is a banger", likes: 40 },
    { text: "0:42 villain entry", likes: 300 },
    { text: "0:43 that look", likes: 10 },
    { text: "2:12 title card", likes: 80 },
    { text: "release on 12:30 show", likes: 0 }, // beyond duration, ignored
  ];
  it("finds the most-mentioned moments in time order", () => {
    const r = reactionCurve(comments, 144)!;
    expect(r.curve.length).toBe(36);
    expect(Math.max(...r.curve)).toBe(100);
    expect(r.moments.map((m) => m.atSec)).toEqual([42, 100, 132]);
    expect(r.moments[1].label).toBe("the hook step!!!");
  });
  it("gives each moment a different label", () => {
    const r = reactionCurve([...comments, { text: "0:40 villain entry", likes: 9999 }, { text: "2:12 villain entry", likes: 9999 }], 144)!;
    expect(new Set(r.moments.map((m) => m.label)).size).toBe(r.moments.length);
  });
  it("refuses to draw from too little data", () => {
    expect(reactionCurve([{ text: "0:10 wow", likes: 1 }], 120)).toBeNull();
  });
});

describe("pulse", () => {
  it("stays within 0–100 and rewards stronger signals", () => {
    const weak = pulseScore({ views: 50_000, viewsPerDay: 2_000, likes: 500, comments: 40, sentiment: { positive: 30, negative: 40 }, trendsIndex: 5 });
    const strong = pulseScore({ views: 40_000_000, viewsPerDay: 1_500_000, likes: 1_200_000, comments: 60_000, sentiment: { positive: 70, negative: 10 }, trendsIndex: 90 });
    expect(weak.pulse).toBeGreaterThanOrEqual(0);
    expect(strong.pulse).toBeLessThanOrEqual(100);
    expect(strong.pulse).toBeGreaterThan(weak.pulse + 30);
  });
  it("scores sentiment as the positive share of opinionated comments", () => {
    expect(pulseScore({ views: null, viewsPerDay: null, likes: null, comments: null, sentiment: { positive: 60, negative: 20 }, trendsIndex: null }).parts.sentiment).toBe(75);
  });
  it("re-weights when a source is missing", () => {
    const p = pulseScore({ views: 1_000_000, viewsPerDay: null, likes: null, comments: null, sentiment: null, trendsIndex: null });
    expect(p.pulse).toBe(p.parts.reach);
  });
  it("computes daily view growth", () => {
    expect(viewsPerDay({ views: 3_000, day: "2026-12-03" }, { views: 1_000, day: "2026-12-01" }, null)).toBe(1_000);
  });
});

describe("forecast", () => {
  it("scales with views, market and calibration", () => {
    const base = forecastOpening({ views: 40_000_000, pulse: 80, language: "hi" }, { factor: 1, films: 0 })!;
    const marathi = forecastOpening({ views: 40_000_000, pulse: 80, language: "mr" }, { factor: 1, films: 0 })!;
    const calibrated = forecastOpening({ views: 40_000_000, pulse: 80, language: "hi" }, { factor: 0.5, films: 6 })!;
    expect(base.low).toBeLessThan(base.high);
    expect(marathi.mid).toBeLessThan(base.mid);
    expect(calibrated.mid).toBeCloseTo(base.mid / 2, 0);
    expect(calibrated.high - calibrated.low).toBeLessThan((base.high - base.low) / 2);
  });
  it("calibrates with a clamped median", () => {
    expect(calibrate([])).toEqual({ factor: 1, films: 0 });
    expect(calibrate([{ actual: 20, forecastMid: 10 }, { actual: 10, forecastMid: 10 }, { actual: 500, forecastMid: 10 }]).factor).toBe(2);
  });
  it("treats release day through Sunday as the opening weekend", () => {
    expect(openingWeekendDays("2026-12-11")).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]); // Fri
    expect(openingWeekendDays("2026-12-10")).toEqual(["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]); // Thu
  });
});

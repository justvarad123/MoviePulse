import { describe, it, expect } from "vitest";
import { buildPlan, diagnoseCities, learnFromCampaigns, scoreTactics, PLAYBOOK, type CityEvidence, type FilmContext } from "@/lib/analytics/pull";

const city = (city: string, over: Partial<CityEvidence> = {}): CityEvidence => ({
  city, tier: 1, potential: 80, ownLanguage: 1, buzz: null, buzzWeekAgo: null, igShare: null, clicks: null, spendLakh: null,
  bookingShare: null, showsShare: null, occupancyPct: null, languageMomentum: null, ...over,
});
const film: FilmContext = { daysToRelease: 20, genres: ["Action", "Thriller"], language: "hi", panIndia: false, sentimentPositive: 0.6 };
const dx = (cities: CityEvidence[], f: Partial<FilmContext> = {}) => diagnoseCities(cities, { ...film, ...f });
const of = (r: ReturnType<typeof dx>, c: string) => r.find((x) => x.city === c)!;

describe("diagnosis", () => {
  it("calls a big market with no search interest 'unaware', with low confidence", () => {
    const r = of(dx([city("Mumbai"), city("Pune", { potential: 40, buzz: 70 })]), "Mumbai");
    expect(r.diagnosis).toBe("unaware");
    expect(r.confidence).toBe("low");
    expect(r.evidence[0]).toMatch(/assumed low/);
  });

  it("spots a language barrier for a pan-India dub in a non-native city", () => {
    expect(of(dx([city("Mumbai", { ownLanguage: 0, buzz: 10 })], { language: "te", panIndia: true }), "Mumbai").diagnosis).toBe("language_gap");
  });

  it("spots fading interest from the weekly trend", () => {
    const r = of(dx([city("Pune", { buzz: 30, buzzWeekAgo: 60 })]), "Pune");
    expect(r.diagnosis).toBe("fading");
    expect(r.evidence).toContain("Buzz down 50% in a week");
  });

  it("calls a known film with weak bookings 'aware, not booking'", () => {
    const r = of(dx([city("Delhi NCR", { buzz: 70, bookingShare: 10 }), city("Pune", { potential: 80, buzz: 40, bookingShare: 90 })]), "Delhi NCR");
    expect(r.diagnosis).toBe("not_converting");
    expect(r.confidence).toBe("medium");
  });

  it("calls a hot, well-booking city 'already hot'", () => {
    expect(of(dx([city("Delhi NCR", { buzz: 80, bookingShare: 70 }), city("Pune", { buzz: 20, bookingShare: 30 })]), "Delhi NCR").diagnosis).toBe("momentum");
  });

  it("puts supply before marketing when shows are short of demand", () => {
    const r = dx([city("Hyderabad", { showsShare: 5, buzz: 30 }), city("Pune", { showsShare: 95 })]);
    expect(of(r, "Hyderabad").diagnosis).toBe("short_on_shows");
  });

  it("after release: liked but empty = word of mouth; disliked and empty = stop", () => {
    expect(of(dx([city("Pune", { occupancyPct: 18 })], { daysToRelease: -2, sentimentPositive: 0.6 }), "Pune").diagnosis).toBe("word_of_mouth");
    const bad = of(dx([city("Pune", { occupancyPct: 18 })], { daysToRelease: -2, sentimentPositive: 0.2 }), "Pune");
    expect(bad.diagnosis).toBe("weak_reception");
    expect(bad.pullScore).toBeLessThan(15);
  });

  it("ranks by pull score: bigger, colder markets first", () => {
    const r = dx([city("Small", { potential: 20, buzz: 10 }), city("Big", { potential: 90, buzz: 10 })]);
    expect(r[0].city).toBe("Big");
  });
});

describe("tactics", () => {
  const unaware = of(dx([city("Mumbai")]), "Mumbai");

  it("picks reach tactics for an unaware city and none that need release first", () => {
    const t = scoreTactics(unaware, film, new Map());
    expect(t.length).toBeGreaterThan(2);
    expect(t.some((s) => s.tactic.id === "audience_reactions")).toBe(false);
    for (const s of t) expect(s.tactic.fixes.unaware ?? 0).toBeGreaterThan(0);
  });

  it("drops pre-release tactics after release and favours word of mouth", () => {
    const wom = of(dx([city("Pune", { occupancyPct: 18 })], { daysToRelease: -2 }), "Pune");
    const t = scoreTactics(wom, { ...film, daysToRelease: -2 }, new Map());
    expect(t[0].tactic.stage).toBe("word_of_mouth");
    expect(t.every((s) => s.tactic.window !== "pre")).toBe(true);
  });

  it("discounts tactics that need more lead time than is left", () => {
    const early = scoreTactics(unaware, film, new Map()).find((s) => s.tactic.id === "dubbed_cut");
    const late = scoreTactics(unaware, { ...film, daysToRelease: 4 }, new Map()).find((s) => s.tactic.id === "local_creators")!;
    expect(late.timing).toBeLessThan(1);
    expect(late.reasons[0]).toMatch(/Needs 10 days; 4 left/);
    expect(early).toBeDefined();
  });

  it("recommends asking for more shows first when supply is short, at no media cost", () => {
    const short = of(dx([city("Hyderabad", { showsShare: 5 }), city("Pune", { showsShare: 95 })]), "Hyderabad");
    const t = scoreTactics(short, film, new Map());
    expect(t[0].tactic.id).toBe("more_shows");
    expect(t[0].free).toBe(true);
  });
});

describe("learning", () => {
  it("rewards channels that beat the producer's average and shrinks small samples", () => {
    const l = learnFromCampaigns([
      { channel: "influencers", spentLakh: 2, bookings: 200, clicks: 0 },
      { channel: "influencers", spentLakh: 2, bookings: 180, clicks: 0 },
      { channel: "outdoor", spentLakh: 4, bookings: 40, clicks: 0 },
    ]);
    expect(l.get("influencers")!.multiplier).toBeGreaterThan(1);
    expect(l.get("outdoor")!.multiplier).toBeLessThan(1);
    expect(l.get("outdoor")!.multiplier).toBeGreaterThanOrEqual(0.6);
  });

  it("ignores campaigns without spend", () => {
    expect(learnFromCampaigns([{ channel: "digital", spentLakh: 0, bookings: 50, clicks: 0 }]).size).toBe(0);
  });

  it("learned weights change the tactic ranking", () => {
    const c = of(dx([city("Mumbai")]), "Mumbai");
    const base = scoreTactics(c, film, new Map()).find((s) => s.tactic.channel === "influencers")!.score;
    const boosted = scoreTactics(c, film, new Map([["influencers", { channel: "influencers", multiplier: 1.5, campaigns: 6, outcomesPerLakh: 90 }]])).find((s) => s.tactic.channel === "influencers")!;
    expect(boosted.score).toBeGreaterThan(base);
    expect(boosted.reasons.join(" ")).toMatch(/Worked in your past campaigns/);
  });
});

describe("budget plan", () => {
  const cities = dx([
    city("Mumbai", { potential: 100, buzz: 10 }), city("Delhi NCR", { potential: 95, buzz: 15 }),
    city("Pune", { potential: 50, buzz: 20, tier: 1 }), city("Indore", { potential: 30, buzz: 5, tier: 2 }),
  ]);
  const ctx = { ...film, releaseDate: "2026-12-30", today: "2026-12-08" };

  it("never exceeds the budget, funds each tactic at least at its minimum, and caps each city", () => {
    const plan = buildPlan({ budgetLakh: 30, cities, film: ctx, learned: new Map() });
    const total = plan.lines.reduce((a, l) => a + l.lakh, 0);
    expect(total + plan.unspentLakh).toBeCloseTo(30, 5);
    for (const l of plan.lines) {
      const t = PLAYBOOK.find((x) => x.id === l.tacticId)!;
      const tier = cities.find((c) => c.city === l.city)!.tier;
      expect(l.lakh).toBeGreaterThanOrEqual(t.costLakh[tier][0] - 1e-9);
      expect(l.lakh).toBeLessThanOrEqual(t.costLakh[tier][1] + 1e-9);
    }
    for (const c of plan.cityTotals) expect(c.lakh).toBeLessThanOrEqual(30 * 0.35 + 1e-9);
    expect(new Set(plan.lines.map((l) => l.city)).size).toBeGreaterThanOrEqual(3);
  });

  it("schedules each line before release with a checkpoint and a stop rule", () => {
    const plan = buildPlan({ budgetLakh: 20, cities, film: ctx, learned: new Map() });
    for (const l of plan.lines) {
      expect(l.start! >= "2026-12-08").toBe(true);
      expect(l.start! <= "2026-12-30").toBe(true);
      expect(l.checkpoint! > l.start!).toBe(true);
      expect(l.stopRule).toMatch(/move what's left to the next city/);
    }
  });

  it("leaves money unspent rather than forcing it into weak tactics", () => {
    const plan = buildPlan({ budgetLakh: 400, cities, film: ctx, learned: new Map() });
    expect(plan.unspentLakh).toBeGreaterThan(0);
  });

  it("skips cities with weak reception", () => {
    const bad = dx([city("Pune", { occupancyPct: 10 })], { daysToRelease: -2, sentimentPositive: 0.1 });
    expect(buildPlan({ budgetLakh: 10, cities: bad, film: { ...ctx, daysToRelease: -2 }, learned: new Map() }).lines).toHaveLength(0);
  });
});

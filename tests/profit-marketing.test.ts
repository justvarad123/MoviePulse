import { describe, it, expect } from "vitest";
import {
  DEFAULT_TERMS, producerShareOfGross, breakEven, scenarios, toDate, waterfall, producerReceiptsForDay, type CostLine, type RevenueLine,
} from "@/lib/analytics/finance";
import { cityOpportunities, normalizeCity, screenSignals } from "@/lib/analytics/markets";
import { optimize, roundPreservingTotal, reallocation } from "@/lib/analytics/optimizer";
import { funnel, biggestLeak, abTest, retargeting } from "@/lib/analytics/funnel";
import { assessDate, audienceOverlap, promoTimeline, suggestFridays } from "@/lib/analytics/release";
import { engagementFlags, shortlistCreators, matchBrands } from "@/lib/analytics/partners";
import { activityImpact, patterns, cityOverlap } from "@/lib/analytics/competitors";

const costs: CostLine[] = [
  { category: "Production", label: "Production budget", plannedCr: 15, actualCr: null },
  { category: "Marketing (P&A)", label: "Marketing budget", plannedCr: 3, actualCr: null },
];

describe("profitability", () => {
  it("keeps the producer's share of gross well below 100%", () => {
    const s = producerShareOfGross(DEFAULT_TERMS);
    // 1/1.18 × weighted share (~45%) ≈ 38%
    expect(s).toBeGreaterThan(0.36);
    expect(s).toBeLessThan(0.4);
  });
  it("works out break-even gross for ₹15 Cr + ₹3 Cr", () => {
    const be = breakEven(costs, [], DEFAULT_TERMS);
    expect(be.investmentCr).toBe(18);
    expect(be.grossNeededCr).toBeCloseTo(18 / producerShareOfGross(DEFAULT_TERMS), 1);
  });
  it("lets signed deals reduce the gross needed, but not expected ones", () => {
    const rev: RevenueLine[] = [
      { kind: "ott", label: "OTT", amountCr: 8, status: "signed" },
      { kind: "music", label: "Music", amountCr: 2, status: "expected" },
    ];
    const be = breakEven(costs, rev, DEFAULT_TERMS);
    expect(be.recoveredByDealsCr).toBe(8);
    expect(be.theatricalReceiptsNeededCr).toBe(10);
  });
  it("uses actual cost when entered", () => {
    expect(breakEven([{ ...costs[0], actualCr: 17 }, costs[1]], [], DEFAULT_TERMS).investmentCr).toBe(20);
  });
  it("orders scenarios worst < expected < best and counts only committed deals in the worst case", () => {
    const rev: RevenueLine[] = [{ kind: "ott", label: "OTT", amountCr: 5, status: "expected" }];
    const sc = scenarios({ costs, revenue: rev, terms: DEFAULT_TERMS, forecast: { low: 4, high: 6 } });
    const [w, e, b] = sc;
    expect(w.nonTheatricalCr).toBe(0);
    expect(e.nonTheatricalCr).toBe(5);
    expect(w.profitCr!).toBeLessThan(e.profitCr!);
    expect(e.profitCr!).toBeLessThan(b.profitCr!);
    expect(e.lifetimeGrossCr).toBeCloseTo(5 * 2.8, 5);
  });
  it("has no revenue estimate without a forecast or expected gross", () => {
    const sc = scenarios({ costs, revenue: [], terms: DEFAULT_TERMS, forecast: null });
    expect(sc.every((s) => s.profitCr === null)).toBe(true);
  });
  it("applies a lower distributor share in later weeks", () => {
    expect(producerReceiptsForDay(10, 0, DEFAULT_TERMS)).toBeGreaterThan(producerReceiptsForDay(10, 21, DEFAULT_TERMS));
    const t = toDate([{ day: "2026-01-02", grossCr: 5 }, { day: "2026-01-12", grossCr: 2 }], "2026-01-02", DEFAULT_TERMS);
    expect(t.grossCr).toBe(7);
    expect(t.receiptsCr).toBeCloseTo((5 / 1.18) * 0.5 + (2 / 1.18) * 0.425, 2);
  });
  it("waterfall ends at producer receipts", () => {
    const wf = waterfall(100, DEFAULT_TERMS);
    const sum = wf.slice(0, -1).reduce((a, s) => a + s.value, 0);
    expect(sum).toBeCloseTo(wf.at(-1)!.value, 1);
  });
});

describe("city opportunity", () => {
  it("normalises Trends city names", () => {
    expect(normalizeCity("Bangalore")).toBe("Bengaluru");
    expect(normalizeCity("New Delhi")).toBe("Delhi NCR");
    expect(normalizeCity("Pune")).toBe("Pune");
  });
  it("flags a big Marathi market with no buzz as a growth city", () => {
    const rows = cityOpportunities({ language: "mr", panIndia: false, buzz: [{ city: "Kolhapur", value: 100 }] });
    const pune = rows.find((r) => r.city === "Pune")!;
    const mumbai = rows.find((r) => r.city === "Mumbai")!;
    expect(pune.segment).toBe("grow");
    expect(mumbai.segment).toBe("grow");
    expect(rows.find((r) => r.city === "Kolhapur")!.segment).toBe("organic");
    expect(rows.find((r) => r.city === "Chennai")).toBeUndefined(); // a Marathi film doesn't reach Chennai
  });
  it("marks a hot big market as convert and ranks it below an equally big cold one", () => {
    const rows = cityOpportunities({ language: "hi", panIndia: false, buzz: [{ city: "Mumbai", value: 100 }] });
    const mumbai = rows.find((r) => r.city === "Mumbai")!;
    const delhi = rows.find((r) => r.city === "Delhi NCR")!;
    expect(mumbai.segment).toBe("convert");
    expect(delhi.opportunity).toBeGreaterThan(mumbai.opportunity);
  });
  it("pan-India widens reach into Hindi markets", () => {
    const solo = cityOpportunities({ language: "te", panIndia: false, buzz: [] });
    const pan = cityOpportunities({ language: "te", panIndia: true, buzz: [] });
    expect(solo.find((r) => r.city === "Jaipur")).toBeUndefined();
    expect(pan.find((r) => r.city === "Jaipur")).toBeDefined();
  });
  it("asks for more shows where they sell out and fewer where seats are empty", () => {
    const opp = cityOpportunities({ language: "hi", panIndia: false, buzz: [] });
    const s = screenSignals([{ city: "Pune", screens: 20, shows: 80, occupancyPct: 72 }, { city: "Jaipur", screens: 12, shows: 40, occupancyPct: 12 }], opp);
    expect(s[0].signal).toBe("add");
    expect(s[1].signal).toBe("cut");
  });
});

describe("budget optimizer", () => {
  const cities = cityOpportunities({ language: "mr", panIndia: false, buzz: [{ city: "Pune", value: 80 }] }).slice(0, 4);
  it("spends exactly the budget", () => {
    const a = optimize({ budgetLakh: 50, objective: "balanced", genres: ["Comedy"], language: "mr", cities });
    expect(a.rows.reduce((s, r) => s + r.lakh, 0)).toBeCloseTo(50, 5);
    for (const r of a.rows) expect(r.cities.reduce((s, c) => s + c.lakh, 0)).toBeCloseTo(r.lakh, 5);
  });
  it("puts more awareness money into low-hype cities than hot ones", () => {
    const a = optimize({ budgetLakh: 50, objective: "awareness", genres: ["Drama"], language: "mr", cities });
    const pune = a.cityTotals.find((c) => c.city === "Pune")!; // buzz 80
    const mumbai = a.cityTotals.find((c) => c.city === "Mumbai")!; // big, cold
    expect(mumbai.lakh).toBeGreaterThan(pune.lakh);
  });
  it("learns from cheaper channels", () => {
    const base = optimize({ budgetLakh: 50, objective: "balanced", genres: [], language: "hi", cities });
    const learned = optimize({ budgetLakh: 50, objective: "balanced", genres: [], language: "hi", cities, performance: [
      { channel: "youtube", spentLakh: 5, outcomes: 5000 }, { channel: "digital", spentLakh: 5, outcomes: 500 },
    ] });
    const yt = (x: typeof base) => x.rows.find((r) => r.channel === "youtube")!.lakh;
    expect(yt(learned)).toBeGreaterThan(yt(base));
  });
  it("rounds without losing money", () => {
    expect(roundPreservingTotal([3.33, 3.33, 3.34], 10, 0.5).reduce((a, b) => a + b, 0)).toBe(10);
  });
  it("suggests moving money from expensive to cheap campaigns", () => {
    const r = reallocation([
      { id: 1, name: "A", channel: "digital", city: null, spentLakh: 2, outcomes: 2000 },
      { id: 2, name: "B", channel: "youtube", city: null, spentLakh: 2, outcomes: 1000 },
      { id: 3, name: "C", channel: "tv_radio", city: null, spentLakh: 4, outcomes: 200 },
    ]);
    expect(r.moves[0].from).toBe("C");
    expect(r.moves[0].to).toBe("A");
  });
});

describe("conversion", () => {
  it("computes step rates only between counted stages", () => {
    const s = funnel({ views: 1_000_000, engaged: 40_000, avgViewPct: null, clicks: 3_000, pageVisits: null, tickets: 600 });
    expect(s.find((x) => x.key === "watched")!.value).toBeNull();
    expect(s.find((x) => x.key === "engaged")!.rateFromPrev).toBeCloseTo(0.04);
    expect(s.find((x) => x.key === "tickets")!.rateFromPrev).toBeCloseTo(0.2);
  });
  it("finds the leakiest step", () => {
    const s = funnel({ views: 1_000_000, engaged: 40_000, avgViewPct: 50, clicks: 50, pageVisits: 40, tickets: 10 });
    expect(biggestLeak(s)!.stage.key).toBe("clicks");
  });
  it("calls a clear A/B difference significant and a small one not", () => {
    expect(abTest({ clicks: 100, impressions: 10_000 }, { clicks: 160, impressions: 10_000 })!.significant).toBe(true);
    expect(abTest({ clicks: 10, impressions: 1_000 }, { clicks: 12, impressions: 1_000 })!.significant).toBe(false);
  });
  it("recommends retargeting where clicks don't turn into tickets", () => {
    const r = retargeting([{ city: "Pune", clicks: 400, tickets: 10, buzz: 60 }, { city: "Nagpur", clicks: 0, tickets: null, buzz: 70 }]);
    expect(r.map((x) => x.city)).toEqual(["Pune", "Nagpur"]);
  });
});

describe("release strategy", () => {
  const others = [
    { id: 2, title: "Big Hindi Action", language: "hi", genres: ["Action"], releaseDate: "2027-01-15", pulse: 85, views: 60_000_000 },
    { id: 3, title: "Small Tamil Drama", language: "ta", genres: ["Drama"], releaseDate: "2027-02-05", pulse: 30, views: 2_000_000 },
  ];
  it("scores overlap by language, then genre", () => {
    expect(audienceOverlap({ language: "hi", genres: ["Action"] }, others[0])).toBeCloseTo(1.3);
    expect(audienceOverlap({ language: "mr", genres: ["Comedy"] }, others[1])).toBeCloseTo(0.15);
  });
  it("prefers a clear Friday over a clash with a big same-language film", () => {
    const film = { id: 1, language: "hi", genres: ["Action"] };
    const clash = assessDate(film, "2027-01-15", others);
    const clear = assessDate(film, "2027-02-19", others);
    expect(clear.score).toBeGreaterThan(clash.score);
    expect(clash.clashes[0].film.id).toBe(2);
  });
  it("rewards a festival opening for the right audience", () => {
    const film = { language: "ml", genres: ["Drama"] };
    const onam = assessDate(film, "2027-09-10", []); // Onam 12 Sep 2027
    const plain = assessDate(film, "2027-09-24", []);
    expect(onam.score).toBeGreaterThan(plain.score);
    expect(onam.holidays.map((h) => h.name)).toContain("Onam");
  });
  it("suggests only Fridays and builds a T-minus calendar", () => {
    const s = suggestFridays({ language: "hi", genres: [] }, "2027-01-01", 6, others);
    expect(s.every((a) => a.weekday === "Friday")).toBe(true);
    const t = promoTimeline("2027-03-05", ["Pune"], ["Mumbai"]);
    expect(t.find((x) => x.offset === 0)!.day).toBe("2027-03-05");
    expect(t.find((x) => x.offset === -21)!.detail).toContain("Pune");
  });
});

describe("partners", () => {
  it("flags suspicious engagement", () => {
    expect(engagementFlags({ followers: 500_000, avgViews: 5_000, avgLikes: 800, avgComments: 2 }).flags.length).toBeGreaterThanOrEqual(2);
    expect(engagementFlags({ followers: 200_000, avgViews: 60_000, avgLikes: 8_000, avgComments: 300 }).flags).toEqual([]);
  });
  it("ranks a Pune Marathi comedy creator first for a Marathi comedy targeting Pune", () => {
    const base = { avgViews: 80_000, avgLikes: 6_000, avgComments: 200, followers: 150_000, costLakhMin: 1, costLakhMax: 2, verified: false };
    const list = shortlistCreators([
      { ...base, id: 1, name: "Delhi gamer", cities: ["Delhi"], languages: ["hi"], categories: ["gaming"] },
      { ...base, id: 2, name: "Pune comic", cities: ["Pune"], languages: ["mr"], categories: ["comedy"] },
    ], { language: "mr", genres: ["Comedy"] }, ["Pune"]);
    expect(list[0].creator.id).toBe(2);
    expect(list[0].why.join(" ")).toContain("Pune");
  });
  it("matches a youth brand to a youth film", () => {
    const m = matchBrands([
      { id: 1, name: "Snack app", categories: ["food delivery"], audienceTags: ["youth", "urban"], cities: [], languages: [] },
      { id: 2, name: "Pension fund", categories: ["finance"], audienceTags: ["retirees"], cities: [], languages: [] },
    ], { language: "hi", genres: ["Action", "Comedy"] }, ["Mumbai"], 20_000_000);
    expect(m[0].brand.id).toBe(1);
    expect(m[0].valueLakh.high).toBeGreaterThan(m[0].valueLakh.low);
  });
});

describe("competitors", () => {
  it("measures Pulse lift after a logged move", () => {
    const hist = new Map([[7, [{ day: "2027-01-01", pulse: 40 }, { day: "2027-01-02", pulse: 41 }, { day: "2027-01-04", pulse: 50 }, { day: "2027-01-09", pulse: 70 }]]]);
    const imp = activityImpact([{ id: 1, filmId: 7, day: "2027-01-02", channel: "influencers", description: "x" }], hist);
    expect(imp[0].lift).toBe(10); // day before (40) → last point within 3 days (50)
    expect(patterns(imp)[0]).toEqual({ channel: "influencers", n: 1, avgLift: 10 });
  });
  it("computes city overlap", () => {
    expect(cityOverlap([{ city: "Pune" }, { city: "Mumbai" }], [{ city: "Bombay" }, { city: "Nagpur" }])).toBe(33);
  });
});

import { describe, it, expect } from "vitest";
import { actorProfile, actorCityPull, castCities, castCityPull, castInsights, billingWeight, topCast, type ActorInput } from "@/lib/analytics/actors";
import { cityOpportunityScore } from "@/lib/analytics/cage";
import { diagnoseCities, type CityEvidence } from "@/lib/analytics/pull";

const actor = (over: Partial<ActorInput> = {}): ActorInput => ({
  actorId: 1, name: "Arjun", billing: 0, character: null,
  langs: [
    { lang: "en", views30: 270_000, views7: 70_000, prev7: 55_000 },
    { lang: "ta", views30: 240_000, views7: 40_000, prev7: 36_000 },
    { lang: "te", views30: 120_000, views7: 30_000, prev7: 28_000 },
    { lang: "hi", views30: 20_000, views7: 5_000, prev7: 5_000 },
  ], ...over,
});
const name = (l: string) => l;

describe("actor profile", () => {
  it("ranks regional following after adjusting for each edition's readership", () => {
    const p = actorProfile(actor());
    expect(p.regional.map((r) => r.lang)).toEqual(["ta", "te", "hi"]);
    expect(p.regional[0].strength).toBeGreaterThan(p.regional[2].strength);
    expect(p.regional.some((r) => r.lang === "en")).toBe(false);
    expect(p.starPower).toBeGreaterThan(60);
    expect(p.momentumPct).toBe(Math.round(((145_000 - 124_000) / 124_000) * 100));
  });

  it("treats an actor with no articles as unmeasured, not weak", () => {
    const p = actorProfile(actor({ langs: [] }));
    expect(p.hasData).toBe(false);
    expect(actorCityPull(p, "Chennai")).toBeNull();
    expect(castCityPull([p], "Chennai")).toBeNull();
  });
});

describe("city pull", () => {
  const p = actorProfile(actor());
  it("is strongest where the city's language matches the following", () => {
    expect(actorCityPull(p, "Chennai")!).toBeGreaterThan(actorCityPull(p, "Kolkata")!);
    expect(actorCityPull(p, "Hyderabad")!).toBeGreaterThan(actorCityPull(p, "Ahmedabad")!);
  });

  it("weights the lead more than supporting cast", () => {
    const supporting = actorProfile(actor({ actorId: 2, billing: 3, langs: [{ lang: "hi", views30: 900_000, views7: 1, prev7: 1 }] }));
    const pull = castCityPull([p, supporting], "Chennai")!;
    expect(pull).toBeGreaterThan(castCityPull([{ ...p, billing: 3 }, { ...supporting, billing: 0 }], "Chennai")!);
    expect(billingWeight(0)).toBeGreaterThan(billingWeight(2));
  });

  it("finds where the cast travels beyond the film's language, and where it's unknown", () => {
    const cities = castCities([p], "ta");
    const ins = castInsights([p], cities, name);
    expect(ins.find((i) => i.kind === "travels")?.text).toMatch(/Hyderabad/);
    expect(ins.find((i) => i.kind === "home")?.text).toMatch(/ta audiences/);
  });

  it("says so when no cast member can be measured", () => {
    expect(castInsights([actorProfile(actor({ langs: [] }))], [], name)[0].kind).toBe("no_data");
  });
});

describe("TMDB cast", () => {
  it("keeps billed actors in order and drops crew", () => {
    const c = topCast([
      { id: 3, name: "C", character: "x", order: 2, profile_path: null, known_for_department: "Acting" },
      { id: 1, name: "A", character: "", order: 0, profile_path: null, known_for_department: "Acting" },
      { id: 9, name: "Dir", character: null, order: 1, profile_path: null, known_for_department: "Directing" },
    ]);
    expect(c.map((x) => [x.name, x.billing, x.character])).toEqual([["A", 0, null], ["C", 1, "x"]]);
  });
});

describe("cast pull in the opportunity score", () => {
  it("raises interest where the cast has a following", () => {
    const base: CityEvidence = { city: "Hyderabad", tier: 1, potential: 60, ownLanguage: 0.3, buzz: 20, buzzWeekAgo: null, igShare: null, clicks: null, spendLakh: null, bookingShare: null, showsShare: null, occupancyPct: null, languageMomentum: null };
    const film = { daysToRelease: 20, genres: ["Action"], language: "ta", panIndia: true, sentimentPositive: 0.6 };
    const d = diagnoseCities([base], film)[0];
    const strong = cityOpportunityScore({ ...base, castPull: 85 }, d, film, null, 15);
    const none = cityOpportunityScore(base, d, film, null, 15);
    expect(strong.parts.I).toBeGreaterThan(none.parts.I);
    expect(strong.why.join(" ")).toMatch(/following here/);
  });
});

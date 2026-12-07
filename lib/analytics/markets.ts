// City Buzz → City Opportunity. Finds markets where a film *could* sell but buzz is low.
//
// Market size is a planning reference (relative theatrical contribution, Mumbai = 10), and
// language affinity says how much of that market a film in a given language can reach.
// Buzz is the Google Trends city value (0–100). A big market with little buzz is where
// extra awareness money has the most room to work.

export type CityRef = { city: string; size: number; tier: 1 | 2; lang: Record<string, number> };

export const CITIES: CityRef[] = [
  { city: "Mumbai", size: 10, tier: 1, lang: { hi: 1, mr: 0.6, en: 0.8, gu: 0.3 } },
  { city: "Delhi NCR", size: 10, tier: 1, lang: { hi: 1, pa: 0.5, en: 0.8 } },
  { city: "Bengaluru", size: 8, tier: 1, lang: { kn: 0.9, hi: 0.6, ta: 0.6, te: 0.6, ml: 0.5, en: 0.9 } },
  { city: "Hyderabad", size: 8, tier: 1, lang: { te: 1, hi: 0.6, en: 0.6 } },
  { city: "Chennai", size: 7, tier: 1, lang: { ta: 1, en: 0.6, te: 0.3, ml: 0.2 } },
  { city: "Pune", size: 5, tier: 1, lang: { mr: 0.9, hi: 0.8, en: 0.6 } },
  { city: "Kolkata", size: 5, tier: 1, lang: { bn: 1, hi: 0.5, en: 0.5 } },
  { city: "Ahmedabad", size: 4, tier: 1, lang: { gu: 1, hi: 0.8 } },
  { city: "Kochi", size: 3, tier: 2, lang: { ml: 1, ta: 0.4, en: 0.3 } },
  { city: "Vijayawada", size: 3, tier: 2, lang: { te: 1 } },
  { city: "Coimbatore", size: 2.5, tier: 2, lang: { ta: 1, ml: 0.3 } },
  { city: "Visakhapatnam", size: 2.5, tier: 2, lang: { te: 1, hi: 0.3 } },
  { city: "Jaipur", size: 2.5, tier: 2, lang: { hi: 1 } },
  { city: "Lucknow", size: 2.5, tier: 2, lang: { hi: 1 } },
  { city: "Surat", size: 2.5, tier: 2, lang: { gu: 1, hi: 0.7 } },
  { city: "Chandigarh", size: 2, tier: 2, lang: { pa: 0.9, hi: 0.8 } },
  { city: "Indore", size: 2, tier: 2, lang: { hi: 1 } },
  { city: "Nagpur", size: 2, tier: 2, lang: { mr: 0.7, hi: 0.9 } },
  { city: "Thiruvananthapuram", size: 2, tier: 2, lang: { ml: 1 } },
  { city: "Madurai", size: 2, tier: 2, lang: { ta: 1 } },
  { city: "Mysuru", size: 1.5, tier: 2, lang: { kn: 1 } },
  { city: "Nashik", size: 1.5, tier: 2, lang: { mr: 0.9, hi: 0.6 } },
  { city: "Ludhiana", size: 1.5, tier: 2, lang: { pa: 1, hi: 0.5 } },
  { city: "Bhopal", size: 1.5, tier: 2, lang: { hi: 1 } },
  { city: "Patna", size: 1.5, tier: 2, lang: { hi: 1 } },
  { city: "Guwahati", size: 1.5, tier: 2, lang: { hi: 0.5, bn: 0.4 } },
  { city: "Bhubaneswar", size: 1.5, tier: 2, lang: { hi: 0.4 } },
  { city: "Kolhapur", size: 1, tier: 2, lang: { mr: 1 } },
  { city: "Aurangabad", size: 1, tier: 2, lang: { mr: 0.9, hi: 0.5 } },
  { city: "Amritsar", size: 1, tier: 2, lang: { pa: 1, hi: 0.4 } },
];

const ALIASES: Record<string, string> = {
  "delhi": "Delhi NCR", "new delhi": "Delhi NCR", "gurgaon": "Delhi NCR", "gurugram": "Delhi NCR", "noida": "Delhi NCR",
  "ghaziabad": "Delhi NCR", "faridabad": "Delhi NCR", "bangalore": "Bengaluru", "thane": "Mumbai", "navi mumbai": "Mumbai",
  "secunderabad": "Hyderabad", "calcutta": "Kolkata", "trivandrum": "Thiruvananthapuram", "cochin": "Kochi", "ernakulam": "Kochi",
  "vizag": "Visakhapatnam", "mysore": "Mysuru", "pimpri-chinchwad": "Pune", "pimpri chinchwad": "Pune", "bombay": "Mumbai",
  "madras": "Chennai", "chhatrapati sambhajinagar": "Aurangabad",
};

/** Map a Google Trends or user-typed city name onto the reference list. */
export function normalizeCity(name: string): string {
  const k = name.trim().toLowerCase();
  if (ALIASES[k]) return ALIASES[k];
  return CITIES.find((c) => c.city.toLowerCase() === k)?.city ?? name.trim();
}

/** How much of a city's market a film can reach. Dubbed/pan-India releases reach Hindi markets too. */
export function affinity(c: CityRef, language: string, panIndia: boolean) {
  const own = c.lang[language] ?? 0;
  const hindiDub = panIndia && language !== "hi" ? (c.lang.hi ?? 0) * 0.35 : 0;
  return Math.max(own, hindiDub, panIndia ? 0.1 : 0);
}

export type Segment = "grow" | "convert" | "organic" | "skip";
export const SEGMENTS: Record<Segment, { label: string; action: string }> = {
  grow: { label: "Low hype · big market", action: "Build awareness here first: this is where extra spend has the most room." },
  convert: { label: "Hot market", action: "People already know the film. Push advance booking, keep screens and retarget." },
  organic: { label: "Buzzing small market", action: "Interest is ahead of market size. Cheap creator posts and enough shows will do." },
  skip: { label: "Low priority", action: "Small market and little interest. Leave out unless the budget is large." },
};

export type CityOpportunity = {
  city: string; tier: 1 | 2; potential: number; buzz: number | null; gap: number; opportunity: number; segment: Segment;
};

/**
 * Rank every reference city for this film. Potential is 0–100 (largest reachable market = 100).
 * Buzz is the Trends value, or null when the city was not in the Trends top list (treated as low).
 */
export function cityOpportunities(opts: {
  language: string; panIndia: boolean; buzz: { city: string; value: number }[];
}): CityOpportunity[] {
  const buzz = new Map<string, number>();
  for (const b of opts.buzz) {
    const c = normalizeCity(b.city);
    buzz.set(c, Math.max(buzz.get(c) ?? 0, b.value));
  }
  const raw = CITIES.map((c) => ({ c, reach: c.size * affinity(c, opts.language, opts.panIndia) })).filter((x) => x.reach > 0);
  const max = Math.max(...raw.map((x) => x.reach), 0.0001);
  const rows = raw.map(({ c, reach }) => {
    const potential = Math.round((reach / max) * 100);
    const b = buzz.has(c.city) ? buzz.get(c.city)! : null;
    const bz = b ?? 15; // not in the Trends top list → assume low interest
    const gap = Math.max(0, potential - bz);
    const opportunity = Math.round(potential * (1 - bz / 100) ** 0.7);
    const segment: Segment = potential >= 35 ? (bz < 45 ? "grow" : "convert") : bz >= 45 ? "organic" : "skip";
    return { city: c.city, tier: c.tier, potential, buzz: b, gap, opportunity, segment };
  });
  // Buzzing cities that aren't in the reference list still deserve a row.
  for (const [city, value] of buzz) {
    if (!rows.some((r) => r.city === city)) rows.push({ city, tier: 2, potential: 10, buzz: value, gap: 0, opportunity: Math.round(10 * (1 - value / 100) ** 0.7), segment: value >= 45 ? "organic" : "skip" });
  }
  return rows.sort((a, b) => b.opportunity - a.opportunity || b.potential - a.potential);
}

/** Demand vs screens: flag where shows are short of interest, and where they are wasted. */
export function screenSignals<T extends { city: string; screens: number; shows: number; occupancyPct: number }>(rows: T[], opp: CityOpportunity[]) {
  const byCity = new Map(opp.map((o) => [o.city, o]));
  return rows.map((r) => {
    const o = byCity.get(normalizeCity(r.city));
    const demand = o ? Math.max(o.buzz ?? 15, o.potential * 0.6) : 30;
    let signal: "add" | "hold" | "cut" = "hold";
    let reason = "Shows are in line with demand.";
    if (r.occupancyPct >= 60) { signal = "add"; reason = `Occupancy ${r.occupancyPct}% — shows are selling out. Ask exhibitors for more screens or late shows.`; }
    else if (r.occupancyPct >= 45 && demand >= 50) { signal = "add"; reason = `Good occupancy and strong interest (${Math.round(demand)}). Room for more shows.`; }
    else if (r.occupancyPct < 20 && r.shows >= 10) { signal = "cut"; reason = `Only ${r.occupancyPct}% full across ${r.shows} shows. Move shows to better slots or cities.`; }
    else if (r.occupancyPct < 30 && demand >= 50) { signal = "hold"; reason = "Interest is high but seats aren't filling: check show timings and ticket prices, and retarget."; }
    return { ...r, demand: Math.round(demand), signal, reason };
  });
}

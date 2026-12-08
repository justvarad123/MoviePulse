// Actor Intelligence: where the cast has a following, and how strong it is.
//
// Signal: daily human pageviews of each actor's Wikipedia article in English and nine Indian
// languages (matched exactly through Wikidata's TMDB person id). English views measure overall
// star power; Indian-language views, adjusted for how many people read each edition, measure
// regional following. City pull then follows the language mix of each city.

import { CITIES } from "./markets";

const clamp = (v: number, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, v));

/**
 * Rough readership of each Indian Wikipedia edition relative to English Wikipedia in India.
 * Used only to compare across languages (100k Kannada views mean far more than 100k English
 * ones). Approximate, and editable as better data arrives.
 */
export const READERSHIP: Record<string, number> = { en: 1, hi: 0.15, bn: 0.06, ta: 0.06, ml: 0.06, te: 0.04, mr: 0.03, kn: 0.02, gu: 0.01, pa: 0.01 };

export type LangViews = { lang: string; views30: number; views7: number; prev7: number };
export type ActorInput = { actorId: number; name: string; billing: number; character: string | null; langs: LangViews[] };

export type ActorProfile = {
  actorId: number; name: string; billing: number; character: string | null;
  hasData: boolean; starPower: number; views30: number; momentumPct: number | null;
  regional: { lang: string; strength: number; views30: number }[]; // Indian languages, strongest first
};

/** Billing weight: the lead counts most, supporting cast less. */
export const billingWeight = (b: number) => [1, 0.6, 0.4, 0.3][b] ?? 0.2;

/** Log scale: views at 10^floor ≈ 0, at 10^(floor+3) ≈ 100. */
const logScore = (v: number, floor = 3) => Math.round(clamp(((Math.log10(v + 1) - floor) / 3) * 100));

export function actorProfile(a: ActorInput): ActorProfile {
  const views30 = a.langs.reduce((s, l) => s + l.views30, 0);
  const v7 = a.langs.reduce((s, l) => s + l.views7, 0), p7 = a.langs.reduce((s, l) => s + l.prev7, 0);
  const regional = a.langs.filter((l) => l.lang !== "en" && l.views30 > 0)
    .map((l) => ({ lang: l.lang, views30: l.views30, strength: logScore(l.views30 / (READERSHIP[l.lang] ?? 0.02), 4) }))
    .sort((x, y) => y.strength - x.strength);
  return {
    actorId: a.actorId, name: a.name, billing: a.billing, character: a.character,
    hasData: views30 > 0, starPower: logScore(views30, 3.5), views30,
    momentumPct: p7 > 0 ? Math.round(((v7 - p7) / p7) * 100) : null, regional,
  };
}

/** How strongly one actor pulls in a city: the best match between the city's languages and the actor's following. */
export function actorCityPull(p: ActorProfile, city: string): number | null {
  if (!p.hasData) return null;
  const c = CITIES.find((x) => x.city === city);
  if (!c) return null;
  const strength = new Map(p.regional.map((r) => [r.lang, r.strength]));
  // English-language following counts a little everywhere (multiplex, urban audiences).
  const urban = (c.lang.en ?? 0) * p.starPower * 0.5;
  const best = Object.entries(c.lang).filter(([l]) => l !== "en").reduce((m, [l, w]) => Math.max(m, w * (strength.get(l) ?? 0)), 0);
  return Math.round(Math.max(best, urban));
}

/** The cast's combined pull in a city, weighted by billing. Null when no cast member has data. */
export function castCityPull(profiles: ActorProfile[], city: string): number | null {
  let sum = 0, w = 0;
  for (const p of profiles) {
    const v = actorCityPull(p, city);
    if (v == null) continue;
    sum += v * billingWeight(p.billing); w += billingWeight(p.billing);
  }
  return w ? Math.round(sum / w) : null;
}

export type CastCity = { city: string; tier: 1 | 2; pull: number; filmAffinity: number };

/** Every reference city with the cast's pull and how much the film's own language reaches it. */
export function castCities(profiles: ActorProfile[], filmLanguage: string): CastCity[] {
  return CITIES.map((c) => ({ city: c.city, tier: c.tier, pull: castCityPull(profiles, c.city), filmAffinity: c.lang[filmLanguage] ?? 0 }))
    .filter((c): c is CastCity => c.pull != null)
    .sort((a, b) => b.pull - a.pull);
}

export type CastInsight = { kind: "travels" | "weak" | "rising" | "home" | "no_data"; text: string };

/** Plain-language takeaways a producer can act on. */
export function castInsights(profiles: ActorProfile[], cities: CastCity[], languageName: (l: string) => string): CastInsight[] {
  const out: CastInsight[] = [];
  const withData = profiles.filter((p) => p.hasData);
  if (!withData.length) return [{ kind: "no_data", text: "No Wikipedia articles found for the billed cast yet, so their regional pull can't be measured. Lead with the trailer and story." }];

  const lead = [...withData].sort((a, b) => a.billing - b.billing)[0];
  if (lead.regional[0]) out.push({ kind: "home", text: `${lead.name}'s strongest following is among ${languageName(lead.regional[0].lang)} audiences (strength ${lead.regional[0].strength}).` });

  const travels = cities.filter((c) => c.pull >= 55 && c.filmAffinity < 0.5).slice(0, 3);
  if (travels.length) out.push({ kind: "travels", text: `The cast travels beyond the film's language: ${travels.map((c) => `${c.city} (${c.pull})`).join(", ")}. Put the cast at the front of the campaign there: interviews, visits and dubbed promos.` });

  const weak = cities.filter((c) => c.tier === 1 && c.pull < 30).slice(0, 3);
  if (weak.length) out.push({ kind: "weak", text: `The cast is little known in ${weak.map((c) => c.city).join(", ")}. Lead with the story, the trailer's best moments and word of mouth rather than star appeal.` });

  for (const p of withData) if (p.momentumPct != null && p.momentumPct >= 20) out.push({ kind: "rising", text: `Interest in ${p.name} is up ${p.momentumPct}% this week: a good moment for cast-led content.` });
  return out;
}

// ---- TMDB credits ----------------------------------------------------------------------------

export type CastMember = { tmdbId: number; name: string; character: string | null; billing: number; profilePath: string | null };
export type TmdbCredit = { id: number; name: string; character: string | null; order: number; profile_path: string | null; known_for_department?: string };

/** The billed leads: acting credits in billing order, at most `n`. */
export function topCast(cast: TmdbCredit[], n = 5): CastMember[] {
  return cast.filter((c) => !c.known_for_department || c.known_for_department === "Acting")
    .sort((a, b) => a.order - b.order).slice(0, n)
    .map((c, i) => ({ tmdbId: c.id, name: c.name, character: c.character || null, billing: i, profilePath: c.profile_path }));
}

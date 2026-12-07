// Influencer & Marketing Partner Marketplace, and Sponsorship & Brand Partnership Intelligence.
// Pure scoring helpers: fake-engagement indicators, creator shortlists and brand matching.

import { normalizeCity } from "./markets";

export type Creator = {
  id: number; name: string; cities: string[]; languages: string[]; categories: string[];
  followers: number | null; avgViews: number | null; avgLikes: number | null; avgComments: number | null;
  costLakhMin: number | null; costLakhMax: number | null; verified: boolean;
};

export type Brand = { id: number; name: string; categories: string[]; audienceTags: string[]; cities: string[]; languages: string[] };

/** Warning signs that an audience or its engagement may be bought. Not proof — a reason to ask. */
export function engagementFlags(c: Pick<Creator, "followers" | "avgViews" | "avgLikes" | "avgComments">) {
  const flags: string[] = [];
  const f = c.followers ?? 0;
  const eng = (c.avgLikes ?? 0) + (c.avgComments ?? 0);
  const er = f > 0 ? eng / f : null;
  if (er != null && f >= 5_000) {
    if (er > 0.2) flags.push(`Engagement rate ${(er * 100).toFixed(1)}% is unusually high: check for engagement pods or bought likes.`);
    if (er < 0.005 && f >= 100_000) flags.push(`Engagement rate ${(er * 100).toFixed(2)}% is very low for ${fmtK(f)} followers: the following may be inflated.`);
  }
  if (c.avgViews != null && f >= 20_000) {
    const vr = c.avgViews / f;
    if (vr < 0.03) flags.push(`Average views are only ${(vr * 100).toFixed(1)}% of followers.`);
    if (vr > 3) flags.push(`Average views are ${vr.toFixed(1)}× followers: reach may come from paid boosts or one viral post.`);
  }
  if ((c.avgLikes ?? 0) >= 2_000 && c.avgComments != null && c.avgComments / (c.avgLikes || 1) < 0.003)
    flags.push("Very few comments per like.");
  const risk = Math.min(100, flags.length * 35);
  return { engagementRate: er, flags, risk };
}

const GENRE_CATEGORIES: Record<string, string[]> = {
  Action: ["movies", "entertainment", "fitness", "gaming", "bikes"],
  Comedy: ["comedy", "entertainment", "memes"],
  Romance: ["lifestyle", "music", "dance", "fashion"],
  Music: ["music", "dance"],
  Drama: ["movies", "family", "lifestyle"],
  Family: ["family", "food", "lifestyle", "parenting"],
  Thriller: ["movies", "true crime", "entertainment"],
  Crime: ["movies", "true crime", "entertainment"],
  Horror: ["movies", "horror", "entertainment"],
  History: ["history", "culture", "movies"],
  Fantasy: ["movies", "gaming", "entertainment"],
  Animation: ["family", "kids", "entertainment"],
};

export const categoriesForGenres = (genres: string[]) => [...new Set(genres.flatMap((g) => GENRE_CATEGORIES[g] ?? ["movies", "entertainment"]))];

/** Rank creators for a film's target cities, language and genre. Score 0–100. */
export function shortlistCreators(creators: Creator[], film: { language: string; genres: string[] }, targetCities: string[], budgetLakh?: number) {
  const cats = categoriesForGenres(film.genres);
  const cities = new Set(targetCities.map(normalizeCity));
  return creators.map((c) => {
    const why: string[] = [];
    let score = 0;
    const cityHits = c.cities.map(normalizeCity).filter((x) => cities.has(x));
    if (cityHits.length) { score += 35; why.push(`audience in ${cityHits.join(", ")}`); }
    if (c.languages.includes(film.language)) { score += 30; why.push("creates in the film's language"); }
    else if (c.languages.includes("hi") && film.language !== "hi") score += 8;
    const catHits = c.categories.filter((x) => cats.includes(x.toLowerCase()));
    if (catHits.length) { score += 15; why.push(`${catHits.join(", ")} content`); }
    const e = engagementFlags(c);
    if (e.engagementRate != null && e.engagementRate >= 0.02 && e.engagementRate <= 0.15) { score += 10; why.push(`healthy ${(e.engagementRate * 100).toFixed(1)}% engagement`); }
    const mid = c.costLakhMin != null && c.costLakhMax != null ? (c.costLakhMin + c.costLakhMax) / 2 : c.costLakhMin ?? c.costLakhMax;
    const costPerKViews = mid != null && c.avgViews ? (mid * 100_000) / (c.avgViews / 1000) : null;
    if (costPerKViews != null && costPerKViews <= 300) { score += 10; why.push(`≈₹${Math.round(costPerKViews)} per 1,000 views`); }
    if (c.verified) score += 5;
    score -= e.risk * 0.3;
    const overBudget = budgetLakh != null && c.costLakhMin != null && c.costLakhMin > budgetLakh;
    if (overBudget) score -= 20;
    return { creator: c, score: Math.max(0, Math.round(score)), why, flags: e.flags, costPerKViews, overBudget };
  }).sort((a, b) => b.score - a.score);
}

/** Audience tags a film carries, from its genres, language and cities — used to match brands. */
export function filmAudienceTags(film: { language: string; genres: string[] }) {
  const tags = new Set<string>();
  for (const g of film.genres) {
    if (["Action", "Thriller", "Crime", "Science Fiction", "Horror", "Fantasy", "Adventure"].includes(g)) { tags.add("youth"); tags.add("male-skew"); }
    if (["Romance", "Music"].includes(g)) { tags.add("youth"); tags.add("couples"); tags.add("female-skew"); }
    if (["Comedy"].includes(g)) { tags.add("youth"); tags.add("family"); }
    if (["Family", "Drama", "Animation"].includes(g)) { tags.add("family"); tags.add("kids"); }
    if (["History", "War"].includes(g)) tags.add("mature");
  }
  tags.add(film.language === "hi" || film.language === "en" ? "urban" : "regional");
  tags.add("mass");
  return [...tags];
}

/** Brand fit 0–100 and an indicative partnership value range in ₹ lakh. */
export function matchBrands(brands: Brand[], film: { language: string; genres: string[] }, targetCities: string[], trailerViews: number | null) {
  const ftags = filmAudienceTags(film);
  const cities = new Set(targetCities.map(normalizeCity));
  return brands.map((b) => {
    const why: string[] = [];
    const shared = b.audienceTags.filter((t) => ftags.includes(t.toLowerCase()));
    const union = new Set([...b.audienceTags.map((t) => t.toLowerCase()), ...ftags]).size || 1;
    let score = Math.round((shared.length / union) * 100 * 0.6 + (shared.length ? 15 : 0));
    if (shared.length) why.push(`shares a ${shared.join(", ")} audience`);
    const cityHits = b.cities.map(normalizeCity).filter((c) => cities.has(c));
    if (b.cities.length === 0) { score += 10; why.push("national brand"); }
    else if (cityHits.length) { score += 20; why.push(`active in ${cityHits.join(", ")}`); }
    if (b.languages.includes(film.language)) { score += 10; why.push("markets in the film's language"); }
    score = Math.min(100, score);
    // Rough planning value: co-promotion is priced on the audience the film brings.
    const viewsM = (trailerViews ?? 2_000_000) / 1e6;
    const base = Math.max(5, Math.min(500, 6 * Math.pow(viewsM, 0.8)));
    const valueLakh = { low: Math.round(base * (score / 100) * 0.6), high: Math.round(base * (score / 100) * 1.4) };
    return { brand: b, score, why, valueLakh };
  }).sort((a, b) => b.score - a.score);
}

const fmtK = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));

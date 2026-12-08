import { env, adminEmails } from "@/lib/env";
import { getJson, SourceError } from "./http";

// Wikipedia attention per language edition: free, keyless and licensed for commercial use.
// A film is matched to its Wikidata item by its TMDB id (Wikidata property P4947), so there is
// no fuzzy title matching. The item's sitelinks give the article in each Indian-language
// Wikipedia, and the Wikimedia Pageviews API gives daily human views for each one.

/** Wikipedia editions that matter for Indian releases, keyed by ISO 639-1 code. */
export const WIKI_LANGS = ["en", "hi", "te", "ta", "ml", "kn", "mr", "bn", "pa", "gu"] as const;
export type WikiLang = (typeof WIKI_LANGS)[number];

// Wikimedia asks every client to identify itself with contact details.
function headers() {
  const contact = [...adminEmails][0] ?? env.APP_URL;
  return { "user-agent": `MoviePulse/1.0 (${env.APP_URL}; ${contact})`, "api-user-agent": `MoviePulse/1.0 (${contact})` };
}

type SearchResponse = { query?: { search?: { title: string }[] } };
type EntitiesResponse = { entities?: Record<string, { sitelinks?: Record<string, { title: string }> }> };

export type WikiArticles = { wikidataId: string; articles: Partial<Record<WikiLang, string>> };

/**
 * The Wikidata item and its article title in each supported Wikipedia, or null. Films match on
 * TMDB movie id (P4947), people on TMDB person id (P4985).
 */
export async function findArticles(tmdbId: number, property: "P4947" | "P4985" = "P4947"): Promise<WikiArticles | null> {
  const search = new URL(env.WIKIDATA_BASE_URL);
  search.search = new URLSearchParams({
    action: "query", list: "search", srsearch: `haswbstatement:${property}=${tmdbId}`, srlimit: "1", format: "json", formatversion: "2",
  }).toString();
  const s = await getJson<SearchResponse>(search.toString(), { source: "Wikidata", headers: headers() });
  const qid = s.query?.search?.[0]?.title;
  if (!qid || !/^Q\d+$/.test(qid)) return null;

  const ent = new URL(env.WIKIDATA_BASE_URL);
  ent.search = new URLSearchParams({
    action: "wbgetentities", ids: qid, props: "sitelinks", sitefilter: WIKI_LANGS.map((l) => `${l}wiki`).join("|"), format: "json", formatversion: "2",
  }).toString();
  const e = await getJson<EntitiesResponse>(ent.toString(), { source: "Wikidata", headers: headers() });
  const links = e.entities?.[qid]?.sitelinks ?? {};
  const articles: WikiArticles["articles"] = {};
  for (const l of WIKI_LANGS) if (links[`${l}wiki`]?.title) articles[l] = links[`${l}wiki`].title;
  return { wikidataId: qid, articles };
}

type PageviewsResponse = { items: { timestamp: string; views: number }[] };

const ymd = (day: string) => day.replaceAll("-", "");

/** Daily human pageviews for one article between two IST days (inclusive). Missing days are 0. */
export async function pageviews(lang: WikiLang, article: string, from: string, to: string): Promise<{ day: string; views: number }[]> {
  const title = encodeURIComponent(article.replaceAll(" ", "_"));
  const url = `${env.WIKIMEDIA_BASE_URL}/metrics/pageviews/per-article/${lang}.wikipedia/all-access/user/${title}/daily/${ymd(from)}00/${ymd(to)}00`;
  try {
    const r = await getJson<PageviewsResponse>(url, { source: "Wikipedia", headers: headers() });
    return r.items.map((i) => ({ day: `${i.timestamp.slice(0, 4)}-${i.timestamp.slice(4, 6)}-${i.timestamp.slice(6, 8)}`, views: i.views }));
  } catch (e) {
    // A brand-new article has no pageview data yet: the API answers 404.
    if (e instanceof SourceError && e.status === 404) return [];
    throw e;
  }
}

export type LanguageAttention = { lang: WikiLang; article: string; views7d: number; prev7d: number };

/** Sum the last 7 days and the 7 before, per language, from a daily series. */
export function attention(series: { lang: WikiLang; article: string; days: { day: string; views: number }[] }[], lastDay: string): LanguageAttention[] {
  const last = Date.parse(lastDay);
  const ageDays = (d: string) => Math.round((last - Date.parse(d)) / 86_400_000);
  return series
    .map((s) => ({
      lang: s.lang, article: s.article,
      views7d: s.days.filter((d) => ageDays(d.day) >= 0 && ageDays(d.day) < 7).reduce((a, d) => a + d.views, 0),
      prev7d: s.days.filter((d) => ageDays(d.day) >= 7 && ageDays(d.day) < 14).reduce((a, d) => a + d.views, 0),
    }))
    .sort((a, b) => b.views7d - a.views7d);
}

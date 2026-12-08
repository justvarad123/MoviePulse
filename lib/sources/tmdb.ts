import { env } from "@/lib/env";
import { topCast, type CastMember } from "@/lib/analytics/actors";
import { getJson, SourceError } from "./http";

// Languages tracked by default: Hindi, Tamil, Telugu, Malayalam, Kannada, Marathi, Bengali, Punjabi.
export const INDIAN_LANGUAGES = ["hi", "ta", "te", "ml", "kn", "mr", "bn", "pa"];

export const LANGUAGE_NAMES: Record<string, string> = {
  hi: "Hindi", ta: "Tamil", te: "Telugu", ml: "Malayalam", kn: "Kannada", mr: "Marathi",
  bn: "Bengali", pa: "Punjabi", gu: "Gujarati", en: "English",
};

export const posterUrl = (path: string | null, size: "w185" | "w342" | "w780" | "original" = "w342") =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;

function request<T>(path: string, params: Record<string, string> = {}) {
  if (!env.TMDB_API_KEY) throw new SourceError("TMDB", 0, "TMDB_API_KEY is not set");
  const url = new URL(env.TMDB_BASE_URL + path);
  const isBearer = env.TMDB_API_KEY.length > 40; // v4 read-access tokens are long JWTs
  if (!isBearer) url.searchParams.set("api_key", env.TMDB_API_KEY);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return getJson<T>(url.toString(), {
    source: "TMDB",
    headers: isBearer ? { authorization: `Bearer ${env.TMDB_API_KEY}` } : undefined,
  });
}

type DiscoverResult = { id: number; title: string; original_language: string; release_date: string; popularity: number };

export async function discoverUpcoming(fromDay: string, toDay: string, maxPages = 3): Promise<DiscoverResult[]> {
  const out: DiscoverResult[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await request<{ results: DiscoverResult[]; total_pages: number }>("/discover/movie", {
      region: "IN",
      with_original_language: INDIAN_LANGUAGES.join("|"),
      "release_date.gte": fromDay,
      "release_date.lte": toDay,
      with_release_type: "2|3", // theatrical
      sort_by: "popularity.desc",
      include_adult: "false",
      page: String(page),
    });
    out.push(...r.results);
    if (page >= r.total_pages) break;
  }
  return out;
}

export async function searchMovies(query: string) {
  const r = await request<{ results: DiscoverResult[] }>("/search/movie", { query, region: "IN", include_adult: "false" });
  return r.results.slice(0, 10);
}

type Video = { key: string; site: string; type: string; official: boolean; published_at: string; name: string };
type Details = {
  id: number; title: string; original_title: string; original_language: string; overview: string;
  release_date: string; poster_path: string | null; backdrop_path: string | null;
  genres: { name: string }[];
  videos?: { results: Video[] };
  release_dates?: { results: { iso_3166_1: string; release_dates: { release_date: string; type: number }[] }[] };
  credits?: { cast: { id: number; name: string; character: string | null; order: number; profile_path: string | null; known_for_department?: string }[] };
};

export type { CastMember } from "@/lib/analytics/actors";

export type MovieDetails = {
  tmdbId: number; title: string; originalTitle: string; language: string; overview: string;
  releaseDate: string | null; posterPath: string | null; backdropPath: string | null; genres: string[];
  trailerYoutubeId: string | null;
  cast: CastMember[];
};

export async function getMovie(tmdbId: number): Promise<MovieDetails> {
  const d = await request<Details>(`/movie/${tmdbId}`, { append_to_response: "videos,release_dates,credits", language: "en-US" });
  return {
    tmdbId: d.id,
    title: d.title,
    originalTitle: d.original_title,
    language: d.original_language,
    overview: d.overview,
    releaseDate: indianTheatricalDate(d) ?? (d.release_date || null),
    posterPath: d.poster_path,
    backdropPath: d.backdrop_path,
    genres: d.genres.map((g) => g.name),
    trailerYoutubeId: pickTrailer(d.videos?.results ?? []),
    cast: topCast(d.credits?.cast ?? []),
  };
}

function indianTheatricalDate(d: Details): string | null {
  const ind = d.release_dates?.results.find((r) => r.iso_3166_1 === "IN");
  const theatrical = ind?.release_dates.filter((r) => r.type === 2 || r.type === 3).map((r) => r.release_date.slice(0, 10)).sort();
  return theatrical?.[0] ?? null;
}

/** Latest official trailer on YouTube, falling back to any trailer, then a teaser. */
export function pickTrailer(videos: Video[]): string | null {
  const yt = videos.filter((v) => v.site === "YouTube");
  const rank = (v: Video) => (v.type === "Trailer" ? 2 : v.type === "Teaser" ? 1 : 0) * 10 + (v.official ? 1 : 0);
  const best = yt.filter((v) => rank(v) >= 10).sort((a, b) => rank(b) - rank(a) || b.published_at.localeCompare(a.published_at))[0];
  return best?.key ?? null;
}


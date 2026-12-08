import { env } from "@/lib/env";
import { getJson, SourceError } from "./http";

// Instagram API with Instagram Login (Business Login for Instagram). Only accounts the
// producer connects themselves are read: their own reach, views and engaged-audience cities.
// Nothing here reads other people's accounts or public hashtags.

export const IG_SCOPES = ["instagram_business_basic", "instagram_business_manage_insights"];

const graph = (path: string, token: string, params: Record<string, string> = {}) => {
  const u = new URL(`${env.INSTAGRAM_GRAPH_URL}/${env.INSTAGRAM_API_VERSION}${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("access_token", token);
  return u.toString();
};

export const instagramOAuthConfigured = () => !!(env.INSTAGRAM_APP_ID && env.INSTAGRAM_APP_SECRET);

/** Where to send the producer to approve access. */
export function authorizeUrl(redirectUri: string, state: string) {
  const u = new URL(env.INSTAGRAM_OAUTH_URL);
  u.search = new URLSearchParams({
    client_id: env.INSTAGRAM_APP_ID!, redirect_uri: redirectUri, response_type: "code", scope: IG_SCOPES.join(","), state,
  }).toString();
  return u.toString();
}

type ShortToken = { access_token: string; user_id: number | string };
type LongToken = { access_token: string; token_type?: string; expires_in?: number };

/** Exchange the authorization code for a long-lived (about 60-day) token. */
export async function exchangeCode(code: string, redirectUri: string): Promise<{ token: string; expiresAt: Date | null }> {
  const res = await fetch(env.INSTAGRAM_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({
      client_id: env.INSTAGRAM_APP_ID!, client_secret: env.INSTAGRAM_APP_SECRET!, grant_type: "authorization_code", redirect_uri: redirectUri, code,
    }),
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as ShortToken | { data?: ShortToken[] };
  if (!res.ok) throw new SourceError("Instagram", res.status, `HTTP ${res.status}`, body);
  const short = "data" in body && Array.isArray(body.data) ? body.data[0] : (body as ShortToken);
  if (!short?.access_token) throw new SourceError("Instagram", 0, "No access token in response");

  const u = new URL(`${env.INSTAGRAM_GRAPH_URL}/access_token`);
  u.search = new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: env.INSTAGRAM_APP_SECRET!, access_token: short.access_token }).toString();
  const long = await getJson<LongToken>(u.toString(), { source: "Instagram", retries: 1 });
  return { token: long.access_token, expiresAt: expiry(long.expires_in) };
}

/** Extend a long-lived token for another ~60 days. It must be at least 24 hours old. */
export async function refreshToken(token: string): Promise<{ token: string; expiresAt: Date | null }> {
  const u = new URL(`${env.INSTAGRAM_GRAPH_URL}/refresh_access_token`);
  u.search = new URLSearchParams({ grant_type: "ig_refresh_token", access_token: token }).toString();
  const r = await getJson<LongToken>(u.toString(), { source: "Instagram", retries: 1 });
  return { token: r.access_token, expiresAt: expiry(r.expires_in) };
}

const expiry = (sec?: number) => (sec ? new Date(Date.now() + sec * 1000) : null);

export type IgProfile = { id: string; username: string; followers: number | null; mediaCount: number | null };

export async function getProfile(token: string): Promise<IgProfile> {
  const r = await getJson<{ id?: string; user_id?: string | number; username: string; followers_count?: number; media_count?: number }>(
    graph("/me", token, { fields: "user_id,username,followers_count,media_count" }), { source: "Instagram" });
  return { id: String(r.user_id ?? r.id), username: r.username, followers: r.followers_count ?? null, mediaCount: r.media_count ?? null };
}

type InsightsResponse = {
  data: { name: string; total_value?: { value?: number; breakdowns?: { dimension_keys: string[]; results: { dimension_values: string[]; value: number }[] }[] } }[];
};

/** Account totals for the last 7 days. Metrics an account can't report are left out. */
export async function getWeekTotals(igUserId: string, token: string, now = new Date()) {
  const until = Math.floor(now.getTime() / 1000);
  const since = until - 7 * 86_400;
  const r = await getJson<InsightsResponse>(graph(`/${igUserId}/insights`, token, {
    metric: "reach,views,total_interactions,accounts_engaged", period: "day", metric_type: "total_value", since: String(since), until: String(until),
  }), { source: "Instagram" });
  const pick = (n: string) => r.data.find((d) => d.name === n)?.total_value?.value ?? null;
  return { reach: pick("reach"), views: pick("views"), interactions: pick("total_interactions"), engaged: pick("accounts_engaged") };
}

/**
 * Cities of the people who engaged this month, falling back to follower cities. Instagram
 * returns nothing for accounts under 100 followers or 100 engagements, which is not an error.
 */
export async function getAudienceCities(igUserId: string, token: string): Promise<{ basis: "engaged" | "followers" | null; cities: { city: string; value: number }[] }> {
  for (const [metric, basis] of [["engaged_audience_demographics", "engaged"], ["follower_demographics", "followers"]] as const) {
    try {
      const r = await getJson<InsightsResponse>(graph(`/${igUserId}/insights`, token, {
        metric, period: "lifetime", timeframe: "this_month", metric_type: "total_value", breakdown: "city",
      }), { source: "Instagram" });
      const results = r.data[0]?.total_value?.breakdowns?.[0]?.results ?? [];
      const cities = results
        .map((x) => ({ city: x.dimension_values.at(-1) ?? "", value: x.value }))
        .filter((x) => x.city && x.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 15);
      if (cities.length) return { basis, cities };
    } catch (e) {
      // Insufficient data comes back as a 400; try the next metric.
      const authFailure = e instanceof SourceError && JSON.stringify(e.body ?? "").includes("OAuthException");
      if (!(e instanceof SourceError && e.status === 400) || authFailure) throw e;
    }
  }
  return { basis: null, cities: [] };
}

export type IgPost = {
  id: string; caption: string; type: string; at: string; permalink: string | null; likes: number | null; comments: number | null;
};

export async function getRecentPosts(igUserId: string, token: string, limit = 12): Promise<IgPost[]> {
  const r = await getJson<{ data: { id: string; caption?: string; media_type?: string; media_product_type?: string; timestamp: string; permalink?: string; like_count?: number; comments_count?: number }[] }>(
    graph(`/${igUserId}/media`, token, { fields: "id,caption,media_type,media_product_type,timestamp,permalink,like_count,comments_count", limit: String(limit) }),
    { source: "Instagram" });
  return r.data.map((m) => ({
    id: m.id, caption: (m.caption ?? "").slice(0, 160), type: m.media_product_type ?? m.media_type ?? "POST", at: m.timestamp,
    permalink: m.permalink && /^https:\/\/(www\.)?instagram\.com\//.test(m.permalink) ? m.permalink : null,
    likes: m.like_count ?? null, comments: m.comments_count ?? null,
  }));
}

/** City names from Instagram look like "Pune, Maharashtra". Keep the city part. */
export const igCity = (raw: string) => raw.split(",")[0].trim();

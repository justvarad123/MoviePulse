import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";

// Sources read env at import time, so set it before importing them.
process.env.DATABASE_URL ??= "postgres://unused";
process.env.TOKEN_ENCRYPTION_KEY = "test-key-that-is-long-enough-to-pass-validation";
process.env.WIKIDATA_BASE_URL = "https://wd.test/w/api.php";
process.env.WIKIMEDIA_BASE_URL = "https://wm.test/api/rest_v1";
process.env.INSTAGRAM_GRAPH_URL = "https://ig.test";

type Mods = {
  wiki: typeof import("@/lib/sources/wikipedia");
  ig: typeof import("@/lib/sources/instagram");
  crypto: typeof import("@/lib/crypto");
  state: typeof import("@/lib/igState");
  scoring: typeof import("@/lib/analytics/scoring");
};
let m: Mods;
beforeAll(async () => {
  m = {
    wiki: await import("@/lib/sources/wikipedia"),
    ig: await import("@/lib/sources/instagram"),
    crypto: await import("@/lib/crypto"),
    state: await import("@/lib/igState"),
    scoring: await import("@/lib/analytics/scoring"),
  };
});
afterEach(() => vi.unstubAllGlobals());

/** Route fetch calls to handlers by URL substring; records every URL requested. */
function mockFetch(routes: [string, (u: URL) => { status?: number; body: unknown }][]) {
  const calls: URL[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const u = new URL(String(input));
    calls.push(u);
    const r = routes.find(([k]) => u.toString().includes(k));
    if (!r) return new Response(JSON.stringify({}), { status: 404 });
    const { status = 200, body } = r[1](u);
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }));
  return calls;
}

describe("Wikipedia", () => {
  it("matches a film by its TMDB id on Wikidata and keeps only supported languages", async () => {
    const calls = mockFetch([
      ["list=search", () => ({ body: { query: { search: [{ title: "Q123" }] } } })],
      ["wbgetentities", () => ({ body: { entities: { Q123: { sitelinks: { enwiki: { title: "Dhuaan (film)" }, hiwiki: { title: "धुआँ" }, frwiki: { title: "Dhuaan" } } } } } })],
    ]);
    const r = await m.wiki.findArticles(9001);
    expect(r).toEqual({ wikidataId: "Q123", articles: { en: "Dhuaan (film)", hi: "धुआँ" } });
    expect(calls[0].searchParams.get("srsearch")).toBe("haswbstatement:P4947=9001");
  });

  it("returns null when no Wikidata item has the TMDB id", async () => {
    mockFetch([["list=search", () => ({ body: { query: { search: [] } } })]]);
    expect(await m.wiki.findArticles(1)).toBeNull();
  });

  it("parses daily pageviews and treats a 404 (new article) as no data", async () => {
    mockFetch([
      ["/en.wikipedia/", () => ({ body: { items: [{ timestamp: "2026120100", views: 10 }, { timestamp: "2026120200", views: 25 }] } })],
      ["/hi.wikipedia/", () => ({ status: 404, body: { title: "Not found." } })],
    ]);
    expect(await m.wiki.pageviews("en", "Dhuaan (film)", "2026-12-01", "2026-12-02")).toEqual([{ day: "2026-12-01", views: 10 }, { day: "2026-12-02", views: 25 }]);
    expect(await m.wiki.pageviews("hi", "धुआँ", "2026-12-01", "2026-12-02")).toEqual([]);
  });

  it("sums this week and last week per language, largest first", () => {
    const days = (n: number, v: number) => Array.from({ length: n }, (_, i) => ({ day: `2026-11-${String(30 - i).padStart(2, "0")}`, views: v }));
    const a = m.wiki.attention([
      { lang: "hi", article: "A", days: days(14, 10) },
      { lang: "te", article: "B", days: days(7, 50) },
    ], "2026-11-30");
    expect(a[0]).toMatchObject({ lang: "te", views7d: 350, prev7d: 0 });
    expect(a[1]).toMatchObject({ lang: "hi", views7d: 70, prev7d: 70 });
  });
});

describe("Pulse with Wikipedia", () => {
  it("adds a wiki part and still re-weights when sources are missing", () => {
    const { pulse, parts } = m.scoring.pulseScore({ views: null, viewsPerDay: null, likes: null, comments: null, sentiment: null, trendsIndex: null, wikiViews7d: 1_400_000 });
    expect(parts.wiki).toBe(100);
    expect(pulse).toBe(100);
  });
  it("weights add up to 1", () => {
    expect(Object.values(m.scoring.PULSE_WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });
});

describe("Instagram", () => {
  it("reads 7-day totals and engaged-audience cities", async () => {
    mockFetch([
      ["metric=reach", () => ({ body: { data: [{ name: "reach", total_value: { value: 1200 } }, { name: "views", total_value: { value: 5000 } }] } })],
      ["engaged_audience_demographics", () => ({ body: { data: [{ name: "engaged_audience_demographics", total_value: { breakdowns: [{ dimension_keys: ["timeframe", "city"], results: [
        { dimension_values: ["THIS_MONTH", "Pune, Maharashtra"], value: 40 }, { dimension_values: ["THIS_MONTH", "Mumbai, Maharashtra"], value: 60 },
      ] }] } }] } })],
    ]);
    const week = await m.ig.getWeekTotals("1", "IGAAtoken");
    expect(week).toEqual({ reach: 1200, views: 5000, interactions: null, engaged: null });
    const aud = await m.ig.getAudienceCities("1", "IGAAtoken");
    expect(aud.basis).toBe("engaged");
    expect(aud.cities.map((c) => m.ig.igCity(c.city))).toEqual(["Mumbai", "Pune"]);
  });

  it("falls back to follower cities when engagement is too low (400)", async () => {
    mockFetch([
      ["engaged_audience_demographics", () => ({ status: 400, body: { error: { message: "Not enough data" } } })],
      ["follower_demographics", () => ({ body: { data: [{ total_value: { breakdowns: [{ dimension_keys: ["city"], results: [{ dimension_values: ["Delhi, Delhi"], value: 7 }] }] } }] } })],
    ]);
    expect(await m.ig.getAudienceCities("1", "t")).toEqual({ basis: "followers", cities: [{ city: "Delhi, Delhi", value: 7 }] });
  });

  it("does not hide an expired token behind the city fallback", async () => {
    mockFetch([["demographics", () => ({ status: 400, body: { error: { type: "OAuthException", code: 190, message: "Error validating access token" } } })]]);
    await expect(m.ig.getAudienceCities("1", "t")).rejects.toThrow();
  });

  it("drops post links that aren't on instagram.com", async () => {
    mockFetch([["/media", () => ({ body: { data: [
      { id: "1", caption: "ok", media_product_type: "REELS", timestamp: "2026-12-01T00:00:00Z", permalink: "https://www.instagram.com/p/x/", like_count: 1, comments_count: 2 },
      { id: "2", timestamp: "2026-12-01T00:00:00Z", permalink: "javascript:alert(1)" },
    ] } })]]);
    const posts = await m.ig.getRecentPosts("1", "t");
    expect(posts[0].permalink).toBe("https://www.instagram.com/p/x/");
    expect(posts[1].permalink).toBeNull();
  });
});

describe("token encryption and OAuth state", () => {
  it("round-trips and detects tampering", () => {
    const sealed = m.crypto.seal("IGAAsecret");
    expect(sealed).not.toContain("IGAAsecret");
    expect(m.crypto.open(sealed)).toBe("IGAAsecret");
    const parts = sealed.split(".");
    parts[3] = Buffer.from("tampered").toString("base64url");
    expect(() => m.crypto.open(parts.join("."))).toThrow();
  });

  it("accepts only the matching state for the same user", () => {
    const s = m.state.makeState("user-1", 42);
    expect(m.state.checkState(s, s, "user-1")).toBe(42);
    expect(m.state.checkState(s, s, "user-2")).toBeNull();
    expect(m.state.checkState(s, m.state.makeState("user-1", 42), "user-1")).toBeNull();
    const forged = s.replace(".42.", ".43.");
    expect(m.state.checkState(forged, forged, "user-1")).toBeNull();
    expect(m.state.checkState(null, s, "user-1")).toBeNull();
  });
});

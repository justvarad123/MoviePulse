import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";

process.env.DATABASE_URL ??= "postgres://unused";
process.env.MONID_ENABLED = "true";
process.env.MONID_API_KEY = "monid_test_key";
process.env.MONID_BASE_URL = "https://monid.test";

let monid: typeof import("@/lib/sources/monid");
let reddit: typeof import("@/lib/sources/reddit");
beforeAll(async () => {
  monid = await import("@/lib/sources/monid");
  reddit = await import("@/lib/sources/reddit");
});
beforeEach(() => monid._resetMonidCache());
afterEach(() => vi.unstubAllGlobals());

type Handler = (url: URL, body: Record<string, unknown> | null) => { status?: number; body: unknown; headers?: Record<string, string> };
function mockFetch(h: Handler) {
  const calls: { url: URL; body: Record<string, unknown> | null; auth: string | null }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url, body, auth: new Headers(init?.headers).get("authorization") });
    const r = h(url, body);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json", ...(r.headers ?? {}) } });
  }));
  return calls;
}

describe("Monid client", () => {
  it("sends only free runs (maxCost 0) with the bearer key and returns output", async () => {
    const calls = mockFetch(() => ({ body: { runId: "r1", status: "COMPLETED", output: { posts: [] }, providerResponse: { httpStatus: 200 } } }));
    expect(await monid.runFree("/free/reddit/search", { query: "x" })).toEqual({ posts: [] });
    expect(calls[0].body).toMatchObject({ provider: "sft", endpoint: "/free/reddit/search", maxCost: 0, input: { body: { query: "x" } } });
    expect(calls[0].auth).toBe("Bearer monid_test_key");
  });

  it("polls an asynchronous run until it finishes", async () => {
    let polls = 0;
    const calls = mockFetch((u) => {
      if (u.pathname === "/v1/run") return { status: 202, body: { runId: "r2", status: "READY" } };
      polls++;
      return { body: polls < 2 ? { runId: "r2", status: "RUNNING" } : { runId: "r2", status: "COMPLETED", output: { comments: [1] } } };
    });
    expect(await monid.runFree("/free/reddit/comments", { url: "u" }, { pollMs: 1 })).toEqual({ comments: [1] });
    expect(calls.filter((c) => c.url.pathname === "/v1/runs/r2")).toHaveLength(2);
  });

  it("treats 'no match' (404) as no data", async () => {
    mockFetch(() => ({ status: 404, body: { runId: "r3", status: "COMPLETED", providerResponse: { httpStatus: 404 } } }));
    expect(await monid.runFree("/free/reddit/search", { query: "nothing" })).toBeNull();
  });

  it("raises a limit error on 429 and when a spend control blocks the run", async () => {
    mockFetch(() => ({ status: 429, body: { code: 429, message: "Rate limited", errorCode: "RATE_LIMITED" }, headers: { "retry-after": "3600" } }));
    await expect(monid.runFree("/free/reddit/search", { query: "x" })).rejects.toBeInstanceOf(monid.MonidLimitError);
    mockFetch(() => ({ body: { runId: "r4", status: "BLOCKED", reason: "budget" } }));
    await expect(monid.runFree("/free/reddit/search", { query: "x" })).rejects.toBeInstanceOf(monid.MonidLimitError);
  });

  it("reads the input field name from inspect, once", async () => {
    const calls = mockFetch(() => ({ body: { input: { body: { properties: { searchQuery: { type: "string" }, limit: { type: "number" } }, required: ["searchQuery"] } } } }));
    expect(await monid.inputField("/free/reddit/search", ["query", "q"])).toBe("searchQuery");
    expect(await monid.inputField("/free/reddit/search", ["query", "q"])).toBe("searchQuery");
    expect(calls).toHaveLength(1);
  });

  it("prefers a known field name over other strings", () => {
    expect(monid.pickField({ properties: { sort: { type: "string" }, url: { type: "string" } }, required: ["sort", "url"] }, ["url"])).toBe("url");
    expect(monid.pickField({ properties: { n: { type: "number" } } }, ["q"])).toBeNull();
  });
});

describe("Reddit via Monid", () => {
  it("keeps posts that name the film and drops look-alikes", () => {
    const yes = (title: string, subreddit = "bollywood", film = "Kaalapani Express") => reddit.aboutFilm({ title, subreddit }, film);
    expect(yes("Kaalapani Express trailer is pure goosebumps")).toBe(true);
    expect(yes("Express delivery apps are getting worse")).toBe(false);
    // Short one-word titles need a film word nearby
    expect(reddit.aboutFilm({ title: "Dhuaan teaser review", subreddit: "bollywood" }, "Dhuaan")).toBe(true);
    expect(reddit.aboutFilm({ title: "Dhuaan from my chimney again", subreddit: "HomeImprovement" }, "Dhuaan")).toBe(false);
    expect(reddit.aboutFilm({ title: "Dhuaan song Raat Bhar on loop", subreddit: "BollywoodMusic" }, "Dhuaan")).toBe(true);
    expect(reddit.aboutFilm({ title: "Jawan FDFS done!", subreddit: "india" }, "Jawan")).toBe(true);
  });

  it("maps search output, keeping only reddit.com links", async () => {
    mockFetch((u) => u.pathname === "/v1/inspect"
      ? { body: { input: { body: { properties: { query: { type: "string" } } } } } }
      : { body: { runId: "r", status: "COMPLETED", output: { posts: [
        { id: "a", url: "https://www.reddit.com/r/x/comments/a/", title: "T", subreddit: "x", likes: 5, comments: 2, postedAt: "2026-12-01" },
        { id: "b", url: "javascript:alert(1)", title: "U", subreddit: "r/y", score: 1, numComments: 0 },
      ] } } });
    const posts = await reddit.searchPosts('"T"');
    expect(posts[0]).toMatchObject({ url: "https://www.reddit.com/r/x/comments/a/", likes: 5, comments: 2 });
    expect(posts[1]).toMatchObject({ url: "", subreddit: "y", likes: 1, comments: 0 });
  });

  it("drops deleted comments and finds nested arrays", () => {
    expect(reddit.items({ data: { comments: [{ text: "hi" }] } })).toEqual([{ text: "hi" }]);
  });
});

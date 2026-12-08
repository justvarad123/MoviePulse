// Local stand-in for TMDB, YouTube Data API, Wikidata/Wikimedia pageviews, Instagram and the Claude API, for development without keys
// and for end-to-end tests. Every film, video and comment here is fictional.
//
//   node scripts/mock-apis.mjs            (listens on :4010)
//   TMDB_BASE_URL=http://localhost:4010/tmdb YOUTUBE_BASE_URL=http://localhost:4010/youtube
//   ANTHROPIC_BASE_URL=http://localhost:4010/anthropic
//   WIKIDATA_BASE_URL=http://localhost:4010/wikidata  WIKIMEDIA_BASE_URL=http://localhost:4010/wikimedia
//   INSTAGRAM_GRAPH_URL=http://localhost:4010/instagram/graph
//   INSTAGRAM_OAUTH_URL=http://localhost:4010/instagram/oauth/authorize
//   INSTAGRAM_TOKEN_URL=http://localhost:4010/instagram/oauth/access_token
//   MONID_ENABLED=true MONID_API_KEY=monid_test_key MONID_BASE_URL=http://localhost:4010/monid
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 4010);
const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const films = [
  { id: 9001, title: "Dhuaan", lang: "hi", genres: ["Crime", "Thriller"], release: day(12), video: "dhuaanTrlr1", views: 41_200_000, likes: 1_050_000, comments: 38_000, dur: 144, tone: "hot" },
  { id: 9002, title: "Kaalapani Express", lang: "ta", genres: ["Action", "History"], release: day(19), video: "kaalapaniT1", views: 27_800_000, likes: 640_000, comments: 21_000, dur: 152, tone: "warm" },
  { id: 9003, title: "Pune 411", lang: "mr", genres: ["Comedy", "Drama"], release: day(26), video: "pune411trl1", views: 8_400_000, likes: 260_000, comments: 9_400, dur: 128, tone: "hot" },
  { id: 9004, title: "Mann Mayura", lang: "kn", genres: ["Romance", "Music"], release: day(40), video: "mannMayura1", views: 11_900_000, likes: 150_000, comments: 4_100, dur: 136, tone: "cool" },
  { id: 9005, title: "Ranbhoomi 2", lang: "te", genres: ["Action", "Fantasy"], release: day(45), video: "ranbhoomi2T", views: 63_500_000, likes: 1_900_000, comments: 72_000, dur: 160, tone: "warm" },
];
const byId = new Map(films.map((f) => [f.id, f]));
const byVideo = new Map(films.map((f) => [f.video, f]));

// Views grow a little each real day so the daily refresh shows movement.
const grow = (f) => Math.round(f.views * (1 + ((Date.now() / 86_400_000) % 30) * 0.01));

const commentBank = {
  hot: ["{t} goosebumps 🔥🔥", "{t} this scene is pure fire, blockbuster loading", "Zabardast trailer, waiting for FDFS", "{t} bawaal!!", "Mass entry {t} ❤️", "Best trailer of the year", "{t} the background score 💥", "Can't wait, excited", "release date kab hai?", "boring copy of a Korean film"],
  warm: ["{t} semma mass 🔥", "Visuals are epic {t}", "Looks good, waiting", "{t} that dialogue!", "Music director who?", "First half looks great", "{t} wow", "bit long but fine", "overacting in {t}", "Theatre experience for sure"],
  cool: ["Looks okay", "{t} nice song", "music is good", "Not sure about this one", "boring trailer", "{t} cute scene", "When is the release?", "flop loading", "Nice visuals {t}", "Waiting for reviews"],
};
const fmt = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
function comments(f) {
  const peaks = [Math.round(f.dur * 0.29), Math.round(f.dur * 0.69), Math.round(f.dur * 0.92)];
  const bank = commentBank[f.tone];
  return Array.from({ length: 160 }, (_, i) => {
    const tpl = bank[i % bank.length];
    const p = peaks[i % 3] + ((i * 7) % 5) - 2;
    return { text: tpl.replace("{t}", fmt(Math.max(1, Math.min(f.dur, p)))), likes: Math.round(3000 / (i + 1)) };
  });
}

// Wikipedia: which language editions have an article, and a base daily view count.
// Kaalapani Express gets Telugu and Hindi pages too, so it reads as travelling beyond Tamil.
const wiki = {
  9001: { qid: "Q90001", base: 9000, langs: { en: "Dhuaan (2026 film)", hi: "धुआँ (2026 फ़िल्म)" } },
  9002: { qid: "Q90002", base: 5200, langs: { en: "Kaalapani Express", ta: "காலாபானி எக்ஸ்பிரஸ்", te: "కాలాపాని ఎక్స్‌ప్రెస్", hi: "कालापानी एक्सप्रेस" } },
  9003: { qid: "Q90003", base: 1400, langs: { en: "Pune 411", mr: "पुणे ४११" } },
  9005: { qid: "Q90005", base: 15000, langs: { en: "Ranbhoomi 2", te: "రణభూమి 2", hi: "रणभूमि 2", ta: "ரணபூமி 2" } },
};
const langWeight = { en: 1, hi: 0.55, te: 0.8, ta: 0.7, mr: 0.6 };

// Cast (fictional people). Arjun Selvam leads a Tamil film and co-stars in a Telugu one.
const people = {
  8001: { name: "Kabir Rathod" }, 8002: { name: "Meera Saxena" }, 8003: { name: "Vikram Joshi" },
  8010: { name: "Arjun Selvam" }, 8011: { name: "Nila Raman" }, 8012: { name: "Prakash Iyer" },
  8020: { name: "Siddharth Kale" }, 8021: { name: "Gauri Deshpande" },
  8030: { name: "Rakshith Gowda" }, 8031: { name: "Anvi Shetty" },
  8040: { name: "Ravi Varma" }, 8041: { name: "Sana Qureshi" },
};
const castOf = {
  9001: [[8001, "Inspector Dev"], [8002, "Zoya"], [8003, "Bhau"]],
  9002: [[8010, "Velu"], [8011, "Kayal"], [8012, "Jailer Ross"]],
  9003: [[8020, "Omkar"], [8021, "Sayali"]],
  9004: [[8030, "Manu"], [8031, "Mayura"]],
  9005: [[8040, "Veera"], [8010, "Rudra"], [8041, "Rani"]],
};
// Per-language daily views: an actor's article per edition with its own weight.
const personWiki = {
  8001: { qid: "Q80001", base: 12000, langs: { en: ["Kabir Rathod", 1], hi: ["कबीर राठौड़", 0.5] } },
  8002: { qid: "Q80002", base: 4000, langs: { en: ["Meera Saxena", 1], hi: ["मीरा सक्सेना", 0.4] } },
  8010: { qid: "Q80010", base: 9000, langs: { en: ["Arjun Selvam", 1], ta: ["அர்ஜுன் செல்வம்", 0.75], te: ["అర్జున్ సెల్వం", 0.35], hi: ["अर्जुन सेल्वम", 0.08] } },
  8011: { qid: "Q80011", base: 2500, langs: { en: ["Nila Raman", 1], ta: ["நிலா ராமன்", 0.5], ml: ["നില രാമൻ", 0.3] } },
  8020: { qid: "Q80020", base: 1800, langs: { en: ["Siddharth Kale", 1], mr: ["सिद्धार्थ काळे", 0.9] } },
  8030: { qid: "Q80030", base: 2200, langs: { en: ["Rakshith Gowda", 1], kn: ["ರಕ್ಷಿತ್ ಗೌಡ", 0.7] } },
  8040: { qid: "Q80040", base: 14000, langs: { en: ["Ravi Varma", 1], te: ["రవి వర్మ", 0.8], hi: ["रवि वर्मा", 0.2] } },
  8041: { qid: "Q80041", base: 7000, langs: { en: ["Sana Qureshi", 1], hi: ["सना क़ुरैशी", 0.7] } },
};

const byQid = new Map(Object.entries(wiki).map(([id, w]) => [w.qid, w]));
const byArticle = new Map();
for (const w of Object.values(wiki)) for (const [l, t] of Object.entries(w.langs)) byArticle.set(`${l}:${t.replaceAll(" ", "_")}`, { w, l });
for (const pw of Object.values(personWiki)) {
  const w = { qid: pw.qid, base: pw.base, langs: Object.fromEntries(Object.entries(pw.langs).map(([l, [t]]) => [l, t])), weights: Object.fromEntries(Object.entries(pw.langs).map(([l, [, x]]) => [l, x])) };
  byQid.set(pw.qid, w);
  for (const [l, t] of Object.entries(w.langs)) byArticle.set(`${l}:${t.replaceAll(" ", "_")}`, { w, l });
}

// Instagram: one fictional business account.
const IG = { userId: "17841400000000001", username: "dhuaan.film", followers: 48_200 };
const igCities = [["Mumbai, Maharashtra", 9100], ["Pune, Maharashtra", 6400], ["Delhi, Delhi", 3900], ["Lucknow, Uttar Pradesh", 2100], ["Indore, Madhya Pradesh", 1700], ["Hyderabad, Telangana", 1500], ["Bengaluru, Karnataka", 1200], ["Jaipur, Rajasthan", 900]];
const igPosts = [
  ["Trailer drop. 12 days to go. #Dhuaan", "REELS", 41_000, 1_900],
  ["Behind the scenes: the chase at 1:40", "REELS", 28_500, 1_150],
  ["First look poster", "FEED", 12_300, 410],
  ["Meet the cast this Sunday in Pune", "FEED", 6_800, 230],
  ["Song teaser: Raat Bhar", "REELS", 19_700, 760],
];
// Monid free Reddit tools: fictional threads for two films; one comments call answers async (202).
const redditThreads = {
  "Kaalapani Express": [
    ["Kaalapani Express trailer is pure goosebumps", "kollywood", 1840, 312],
    ["Kaalapani Express: is the Telugu dub coming the same day?", "tollywood", 420, 96],
    ["Box office prediction thread: Kaalapani Express", "BollyBlindsNGossip", 260, 141],
    ["Express delivery apps are getting worse", "india", 90, 30], // noise: doesn't name the film
  ],
  "Dhuaan": [
    ["Dhuaan teaser review: the chase at 1:40 is wild", "bollywood", 990, 204],
    ["Dhuaan song Raat Bhar on loop", "BollywoodMusic", 310, 44],
    ["Dhuaan from my chimney again, any fix?", "HomeImprovement", 12, 9], // noise: not about the movie
  ],
};
const redditComments = [
  ["This looks amazing, can't wait for release", 120], ["Goosebumps at the interval block, blockbuster loading", 88],
  ["Music is fire", 40], ["Looks average, story seems predictable", 22], ["The VFX looks cheap honestly", 15],
  ["Booking first day first show", 61], ["Not sure about the lead pair", 9], ["Mass entry scene is going to be epic", 47],
];
const monidRuns = new Map();
const monidOk = (req) => (req.headers.authorization ?? "") === "Bearer monid_test_key";
const igToken = (t) => typeof t === "string" && t.startsWith("IGAAmock");

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;

  // ---- TMDB ----
  if (p === "/tmdb/discover/movie") {
    return send(res, 200, { page: 1, total_pages: 1, results: films.map((f) => ({ id: f.id, title: f.title, original_language: f.lang, release_date: f.release, popularity: f.views / 1e6 })) });
  }
  if (p === "/tmdb/search/movie") {
    const q = (url.searchParams.get("query") ?? "").toLowerCase();
    const extra = [{ id: 9100, title: "Chandni Raat", original_language: "hi", release_date: day(60), popularity: 3 }];
    return send(res, 200, { results: [...films.map((f) => ({ id: f.id, title: f.title, original_language: f.lang, release_date: f.release, popularity: 1 })), ...extra].filter((r) => r.title.toLowerCase().includes(q)) });
  }
  const m = /^\/tmdb\/movie\/(\d+)$/.exec(p);
  if (m) {
    const id = Number(m[1]);
    const f = byId.get(id) ?? (id === 9100 ? { id, title: "Chandni Raat", lang: "hi", genres: ["Romance"], release: day(60), video: null } : null);
    if (!f) return send(res, 404, { status_message: "Not found" });
    return send(res, 200, {
      id: f.id, title: f.title, original_title: f.title, original_language: f.lang,
      overview: `${f.title} is a fictional film used by the MoviePulse mock data server.`,
      release_date: f.release, poster_path: null, backdrop_path: null, genres: f.genres.map((name) => ({ name })),
      videos: { results: f.video ? [
        { key: f.video + "x", site: "YouTube", type: "Teaser", official: true, published_at: "2026-09-01T00:00:00Z", name: "Teaser" },
        { key: f.video, site: "YouTube", type: "Trailer", official: true, published_at: "2026-11-01T00:00:00Z", name: "Official Trailer" },
      ] : [] },
      release_dates: { results: [{ iso_3166_1: "IN", release_dates: [{ release_date: f.release + "T00:00:00.000Z", type: 3 }] }] },
      credits: { cast: (castOf[f.id] ?? []).map(([pid, character], order) => ({ id: pid, name: people[pid].name, character, order, profile_path: null, known_for_department: "Acting" })) },
    });
  }

  // ---- YouTube ----
  if (p === "/youtube/videos") {
    const ids = (url.searchParams.get("id") ?? "").split(",");
    return send(res, 200, { items: ids.map((id) => byVideo.get(id)).filter(Boolean).map((f) => ({
      id: f.video, snippet: { publishedAt: new Date(Date.now() - 20 * 86_400_000).toISOString() },
      statistics: { viewCount: String(grow(f)), likeCount: String(f.likes), commentCount: String(f.comments) },
      contentDetails: { duration: `PT${Math.floor(f.dur / 60)}M${f.dur % 60}S` },
    })) });
  }
  if (p === "/youtube/commentThreads") {
    const f = byVideo.get(url.searchParams.get("videoId"));
    if (!f) return send(res, 404, { error: { message: "videoNotFound" } });
    const all = comments(f);
    const page = Number(url.searchParams.get("pageToken") ?? 0);
    const slice = all.slice(page * 100, page * 100 + 100);
    return send(res, 200, {
      nextPageToken: (page + 1) * 100 < all.length ? String(page + 1) : undefined,
      items: slice.map((c) => ({ snippet: { topLevelComment: { snippet: { textOriginal: c.text, likeCount: c.likes } } } })),
    });
  }

  // ---- Wikidata / Wikimedia ----
  if (p === "/wikidata") {
    const action = url.searchParams.get("action");
    if (action === "query") {
      const q = url.searchParams.get("srsearch") ?? "";
      const m2 = /P4947=(\d+)/.exec(q), m3 = /P4985=(\d+)/.exec(q);
      const w = m2 ? wiki[m2[1]] : m3 ? personWiki[m3[1]] : null;
      return send(res, 200, { query: { search: w ? [{ title: w.qid }] : [] } });
    }
    if (action === "wbgetentities") {
      const qid = url.searchParams.get("ids");
      const w = byQid.get(qid);
      if (!w) return send(res, 200, { entities: {} });
      const sitelinks = Object.fromEntries(Object.entries(w.langs).map(([l, title]) => [`${l}wiki`, { site: `${l}wiki`, title }]));
      return send(res, 200, { entities: { [qid]: { id: qid, sitelinks } } });
    }
  }
  const pv = /^\/wikimedia\/metrics\/pageviews\/per-article\/(\w+)\.wikipedia\/all-access\/user\/([^/]+)\/daily\/(\d{8})00\/(\d{8})00$/.exec(p);
  if (pv) {
    const hit = byArticle.get(`${pv[1]}:${decodeURIComponent(pv[2])}`);
    if (!hit) return send(res, 404, { title: "Not found." });
    const toDate = (s) => new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T00:00:00Z`);
    const items = [];
    for (let d = toDate(pv[3]); d <= toDate(pv[4]); d = new Date(d.getTime() + 86_400_000)) {
      const age = Math.round((Date.now() - d.getTime()) / 86_400_000);
      // Interest climbs towards release: newer days are higher, with a weekend bump.
      const views = Math.round(hit.w.base * (hit.w.weights?.[hit.l] ?? langWeight[hit.l] ?? 0.5) * (1 + (30 - Math.min(30, age)) / 25) * (d.getUTCDay() % 6 === 0 ? 1.25 : 1));
      items.push({ project: `${hit.l}.wikipedia`, article: pv[2], granularity: "daily", timestamp: d.toISOString().slice(0, 10).replaceAll("-", "") + "00", access: "all-access", agent: "user", views });
    }
    return send(res, 200, { items });
  }

  // ---- Instagram (Business Login for Instagram) ----
  if (p === "/instagram/oauth/authorize") {
    // Stands in for the user tapping "Allow" on Instagram.
    const back = new URL(url.searchParams.get("redirect_uri"));
    if (url.searchParams.get("deny") === "1") { back.searchParams.set("error", "access_denied"); back.searchParams.set("error_reason", "user_denied"); }
    else back.searchParams.set("code", "mockcode123");
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    res.writeHead(302, { location: back.toString() + (back.searchParams.has("code") ? "#_" : "") });
    return res.end();
  }
  if (p === "/instagram/oauth/access_token" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const f = new URLSearchParams(body);
    if (f.get("code") !== "mockcode123" || !f.get("client_secret")) return send(res, 400, { error_type: "OAuthException", code: 400, error_message: "Invalid code" });
    return send(res, 200, { data: [{ access_token: "IGAAmockshort", user_id: IG.userId, permissions: "instagram_business_basic,instagram_business_manage_insights" }] });
  }
  if (p === "/instagram/graph/access_token" || p === "/instagram/graph/refresh_access_token") {
    if (!igToken(url.searchParams.get("access_token"))) return send(res, 400, { error: { type: "OAuthException", code: 190, message: "Invalid token" } });
    return send(res, 200, { access_token: "IGAAmocklonglived0001", token_type: "bearer", expires_in: 5_184_000 });
  }
  const ig = /^\/instagram\/graph\/v[\d.]+\/([^/]+)(?:\/(insights|media))?$/.exec(p);
  if (ig) {
    if (!igToken(url.searchParams.get("access_token"))) return send(res, 400, { error: { type: "OAuthException", code: 190, message: "Invalid OAuth access token" } });
    const [, node, edge] = ig;
    if (node === "me" && !edge) return send(res, 200, { user_id: IG.userId, id: IG.userId, username: IG.username, followers_count: IG.followers, media_count: igPosts.length });
    if (node !== IG.userId) return send(res, 400, { error: { type: "GraphMethodException", code: 100, message: "Unsupported get request" } });
    if (edge === "media") return send(res, 200, { data: igPosts.map(([caption, type, likes, comments], i) => ({
      id: `1790000000000000${i}`, caption, media_type: type === "REELS" ? "VIDEO" : "IMAGE", media_product_type: type,
      timestamp: new Date(Date.now() - (i * 2 + 1) * 86_400_000).toISOString(), permalink: `https://www.instagram.com/p/mock${i}/`, like_count: likes, comments_count: comments,
    })) });
    if (edge === "insights") {
      const metric = url.searchParams.get("metric") ?? "";
      if (metric.endsWith("demographics")) {
        return send(res, 200, { data: [{ name: metric, period: "lifetime", total_value: { breakdowns: [{ dimension_keys: ["timeframe", "city"], results: igCities.map(([c, v]) => ({ dimension_values: ["THIS_MONTH", c], value: metric.startsWith("engaged") ? Math.round(v / 6) : v })) }] } }] });
      }
      const totals = { reach: 182_000, views: 640_000, total_interactions: 27_400, accounts_engaged: 15_900 };
      return send(res, 200, { data: metric.split(",").filter((m) => m in totals).map((m) => ({ name: m, period: "day", total_value: { value: totals[m] } })) });
    }
  }

  // ---- Monid ----
  if (p.startsWith("/monid/v1/")) {
    if (!monidOk(req)) return send(res, 401, { code: 401, message: "Unauthorized", errorCode: "UNAUTHENTICATED" });
    let body = "";
    for await (const chunk of req) body += chunk;
    const j = body ? JSON.parse(body) : {};
    if (p === "/monid/v1/inspect") {
      const field = j.endpoint === "/free/reddit/search" ? { query: { type: "string", description: "Search terms" } } : { url: { type: "string", description: "Reddit post URL" } };
      return send(res, 200, { provider: "sft", endpoint: j.endpoint, method: "POST", price: { type: "PER_CALL", amount: { value: 0, currency: "USD" } }, tags: ["free"], input: { body: { type: "object", properties: field, required: Object.keys(field) }, bodyType: "json" } });
    }
    const runGet = /^\/monid\/v1\/runs\/([\w-]+)$/.exec(p);
    if (runGet) {
      const r = monidRuns.get(runGet[1]);
      if (!r) return send(res, 404, { code: 404, message: "Not found", errorCode: "NOT_FOUND" });
      r.polls++;
      return send(res, 200, r.polls >= 1 ? r.final : { runId: runGet[1], status: "RUNNING" });
    }
    if (p === "/monid/v1/run") {
      if (j.maxCost !== 0) return send(res, 400, { code: 400, message: "test server only runs free endpoints", errorCode: "BAD_REQUEST" });
      const runId = `run_${Math.random().toString(36).slice(2, 10)}`;
      const done = (output, httpStatus = 200) => ({ runId, provider: "sft", endpoint: j.endpoint, status: "COMPLETED", output, providerResponse: { httpStatus } });
      if (j.endpoint === "/free/reddit/search") {
        const q = String(j.input?.body?.query ?? "").replaceAll('"', "").trim().toLowerCase();
        const film = Object.keys(redditThreads).find((t) => t.toLowerCase() === q);
        if (!film) return send(res, 404, done({ error: "No posts found" }, 404));
        return send(res, 200, done({ posts: redditThreads[film].map(([title, sub, likes, comments], i) => ({
          id: `t3_${film.length}${i}`, url: `https://www.reddit.com/r/${sub}/comments/mock${film.length}${i}/`, title, subreddit: sub, author: "someone", text: "",
          likes, comments, postedAt: new Date(Date.now() - (i + 1) * 3 * 86_400_000).toISOString(),
        })) }));
      }
      if (j.endpoint === "/free/reddit/comments") {
        const out = done({ comments: redditComments.map(([text, likes], i) => ({ id: `c${i}`, author: "someone", text, likes, replies: 0, depth: 0 })) });
        if (String(j.input?.body?.url ?? "").endsWith("0/")) { monidRuns.set(runId, { polls: 0, final: out }); return send(res, 202, { runId, provider: "sft", endpoint: j.endpoint, status: "READY" }); }
        return send(res, 200, out);
      }
      return send(res, 404, { code: 404, message: "Endpoint not found for provider", errorCode: "NOT_FOUND" });
    }
  }

  // ---- Claude ----
  if (p === "/anthropic/v1/messages" && req.method === "POST") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const parsedBody = JSON.parse(body);
    const toolName = parsedBody.tools?.[0]?.name;
    if (toolName && toolName !== "save_campaign_ideas") return send(res, 200, mockTool(toolName));
    const brief = JSON.parse(parsedBody.messages[0].content.split("Film data (JSON):\n")[1].split("\n\nSuggest")[0]);
    const city = brief.topCities[0]?.city ?? "Mumbai";
    const moment = brief.moments[0];
    return send(res, 200, {
      id: "msg_mock", type: "message", role: "assistant", model: "mock-claude", stop_reason: "tool_use",
      usage: { input_tokens: 1, output_tokens: 1 },
      content: [{ type: "tool_use", id: "tu_1", name: "save_campaign_ideas", input: { ideas: [
        { channel: "Instagram Reels", idea: `Cut the ${moment ? moment.at : "strongest"} moment into a 12-second loop and seed it with creators in ${city}.`, reach: "4–6M", cost: "₹12–18L", confidence: "High" },
        { channel: "YouTube pre-roll", idea: `Run a 15-second bumper built on the trailer's most-mentioned beat for ${brief.language} viewers.`, reach: "8–11M", cost: "₹25–30L", confidence: "Medium" },
        { channel: "Theatre lobby", idea: `Standees and a photo wall in single screens around ${city} in the final week.`, reach: "1–2M footfall", cost: "₹6–9L", confidence: "Medium" },
        { channel: "Regional press", idea: `Interview pack for ${brief.language} dailies timed ${brief.daysToRelease ?? "a few"} days out.`, reach: "2–3M", cost: "₹4–6L", confidence: "Low" },
      ] } }],
    });
  }

  send(res, 404, { error: `mock: no route for ${p}` });
});

// Structured answers for the profit & marketing tools (trailer advice, proposals, autopilot).
function mockTool(name) {
  const inputs = {
    save_trailer_advice: {
      hooks: [{ moment: "1:40", why: "Most-mentioned beat in comments" }],
      shorts: [
        { title: "The entry", hook: "Open on the lead's entry with the score drop, cut at 12s", platform: "Instagram Reels", durationSec: 12 },
        { title: "The line everyone quotes", hook: "Dialogue first, title card last", platform: "YouTube Shorts", durationSec: 20 },
      ],
      thumbnails: [{ concept: "Lead close-up, red backlight", text: "HE'S BACK" }, { concept: "Wide crowd shot", text: "THIS FRIDAY" }],
      titles: ["Official Trailer | In cinemas this Friday", "Trailer — the moment everyone is talking about"],
      description: "Book now. In cinemas this Friday in Hindi, Marathi and Telugu.",
      abTests: [{ name: "Thumbnail", a: "Close-up", b: "Crowd shot", metric: "click-through rate" }],
    },
    save_creator_proposal: { subject: "Collab for our Friday release", message: "Hi! We loved your recent videos and think your audience would enjoy our film.", deliverables: ["1 reel at T-14", "2 stories at T-3"], suggestedFee: "₹1.5L" },
    save_brand_proposal: { subject: "Co-promotion for a youth release", pitch: "Our audience overlaps yours in Pune and Mumbai.", activations: ["Co-branded reel", "Ticket offer in app"], valueExchange: "Brand visibility in exchange for ₹10L in media" },
    save_city_brief: {
      angle: "Make the film feel local: Pune's own college crowd and its slang.",
      hooks: [
        { line: "Pune, Friday cha plan fix?", language: "Marathi", where: "Reel opener and poster line" },
        { line: "Kothrud to Camp, sab bolenge: Dhuaan dekha?", language: "Hinglish", where: "Creator caption" },
      ],
      creatorBrief: "Pick 3 Pune creators (college, food, comedy). Each reacts to the 1:40 chase in their own style and ends with the city booking link.",
      offer: "First-week student offer at two Pune multiplexes, redeemed with a college ID.",
      avoid: ["Generic Mumbai shots", "Hindi-only captions"],
    },
    save_marketing_plan: {
      summary: "Build awareness in the low-hype big markets first, then convert in the hot cities in release week.",
      segments: [{ name: "Cold big markets", cities: ["Mumbai"], insight: "Large audience, little search interest yet." }],
      briefs: [{ channel: "Regional influencers", format: "Reaction reel", hook: "React to the 1:40 beat", message: "Releasing this Friday" }],
      risks: ["Clash with a bigger release in week 2"],
    },
  };
  return {
    id: "msg_mock", type: "message", role: "assistant", model: "mock-claude", stop_reason: "tool_use",
    usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: "tool_use", id: "tu_2", name, input: inputs[name] ?? {} }],
  };
}

server.listen(PORT, () => console.log(`Mock APIs on http://localhost:${PORT}`));

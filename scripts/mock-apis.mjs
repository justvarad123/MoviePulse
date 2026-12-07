// Local stand-in for TMDB, YouTube Data API and the Claude API, for development without keys
// and for end-to-end tests. Every film, video and comment here is fictional.
//
//   node scripts/mock-apis.mjs            (listens on :4010)
//   TMDB_BASE_URL=http://localhost:4010/tmdb YOUTUBE_BASE_URL=http://localhost:4010/youtube
//   ANTHROPIC_BASE_URL=http://localhost:4010/anthropic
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

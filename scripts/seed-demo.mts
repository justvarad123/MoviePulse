// Seeds a DEMO database with fictional films for recording the product video.
//
//   DEMO_MODE=true DATABASE_URL=postgres://…/moviepulse_demo npx tsx scripts/seed-demo.mts
//
// Refuses to run unless DEMO_MODE=true and the database name contains "demo". It wipes and
// re-creates only the demo user's data and the fictional films below (tmdb ids 9_000_001+), so
// every take shows the same numbers. All films, cities' numbers and money are invented.
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { gte, inArray } from "drizzle-orm";
import bcrypt from "bcryptjs";
import * as s from "../lib/db/schema";

const url = process.env.DATABASE_URL ?? "";
if (process.env.DEMO_MODE !== "true" || !/demo/i.test(new URL(url).pathname)) {
  console.error("Refusing to seed: set DEMO_MODE=true and use a database whose name contains 'demo'.");
  process.exit(1);
}
const client = postgres(url, { max: 1, onnotice: () => {} });
const db = drizzle(client, { schema: s });

export const DEMO_EMAIL = "demo@moviepulse.local";
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const day = (n: number) => new Date(Date.parse(today + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const fri = (n: number) => { const d = new Date(Date.parse(day(n) + "T00:00:00Z")); d.setUTCDate(d.getUTCDate() + ((5 - d.getUTCDay() + 7) % 7)); return d.toISOString().slice(0, 10); };
const wave = (i: number, a = 1) => Math.sin(i * 1.7) * a + Math.cos(i * 0.9) * a * 0.6; // deterministic wobble

async function main() {
  // ---- clean ------------------------------------------------------------------------------
  await db.delete(s.films).where(gte(s.films.tmdbId, 9_000_001));
  await db.delete(s.users).where(inArray(s.users.email, [DEMO_EMAIL]));

  const [user] = await db.insert(s.users).values({ email: DEMO_EMAIL, name: "Demo Producer", passwordHash: await bcrypt.hash("demo-recording", 10), role: "producer" }).returning();

  // ---- films (all fictional) ------------------------------------------------------------------
  const hero = { tmdbId: 9_000_001, title: "Samudra Raaga", language: "te", genres: ["Action", "Drama"], releaseDate: fri(28), overview: "A fisherman's son takes on the cartel that runs his coastline." };
  const family = { tmdbId: 9_000_002, title: "Ghar Ki Roshni", language: "hi", genres: ["Family", "Drama", "Comedy"], releaseDate: fri(55), overview: "Three generations, one leaking house and a wedding in nine days." };
  const flop = { tmdbId: 9_000_003, title: "Mann Kasturi", language: "mr", genres: ["Drama", "Romance"], releaseDate: fri(-71), overview: "A singer returns to Kolhapur to save her father's theatre." };
  const peers = [
    { tmdbId: 9_000_011, title: "Vaat Pahate", language: "mr", genres: ["Drama"], releaseDate: fri(-92), views: 6_800_000 },
    { tmdbId: 9_000_012, title: "Bhetla Toh", language: "mr", genres: ["Comedy"], releaseDate: fri(-57), views: 5_400_000 },
    { tmdbId: 9_000_013, title: "Lal Maati", language: "mr", genres: ["Drama", "Thriller"], releaseDate: fri(-36), views: 7_300_000 },
  ];
  const ins = await db.insert(s.films).values([hero, family, flop, ...peers.map(({ views: _v, ...p }) => p)].map((f) => ({ ...f, trailerYoutubeId: null, trailerDurationSec: 150 }))).returning();
  const id = (tmdb: number) => ins.find((f) => f.tmdbId === tmdb)!.id;
  const H = id(hero.tmdbId), F = id(family.tmdbId), M = id(flop.tmdbId);
  await db.insert(s.watchlist).values([H, F, M].map((filmId) => ({ userId: user.id, filmId })));

  // ---- daily snapshots ------------------------------------------------------------------------
  const snaps: (typeof s.snapshots.$inferInsert)[] = [];
  const parts = (p: number) => ({ growth: p + 4, reach: p - 2, engagement: p + 6, sentiment: p - 5, search: p - 8, wiki: p - 3 });
  for (let i = 29; i >= 0; i--) {
    const t = 29 - i; // 0 → 29, rising
    const views = Math.round(2_200_000 + t * t * 21_000 + t * 140_000);
    const pulse = Math.round(48 + t * 0.95 + wave(t, 1.5));
    snaps.push({
      filmId: H, day: day(-i), trailerViews: views, trailerLikes: Math.round(views * 0.041), trailerComments: Math.round(views * 0.0021),
      trendsIndex: Math.round(34 + t * 1.1 + wave(t, 3)), wikiViews7d: 9_000 + t * 650, sentimentPos: 64, sentimentNeu: 24, sentimentNeg: 12,
      commentsSampled: 300, pulse, pulseParts: parts(pulse), forecastLowCr: 14 + t * 0.12, forecastHighCr: 19 + t * 0.15, forecastRawMidCr: 16.5 + t * 0.13, calibrationFilms: 6,
    });
    const fv = Math.round(1_400_000 + t * 52_000);
    const fp = Math.round(41 + t * 0.45 + wave(t));
    snaps.push({
      filmId: F, day: day(-i), trailerViews: fv, trailerLikes: Math.round(fv * 0.035), trailerComments: Math.round(fv * 0.0015),
      trendsIndex: Math.round(22 + t * 0.4 + wave(t, 2)), wikiViews7d: 4_000 + t * 120, sentimentPos: 58, sentimentNeu: 30, sentimentNeg: 12,
      commentsSampled: 220, pulse: fp, pulseParts: parts(fp), forecastLowCr: 8 + t * 0.04, forecastHighCr: 11 + t * 0.05, forecastRawMidCr: 9.5, calibrationFilms: 6,
    });
  }
  // The flop: 30 days before release (interest peaking early), then after release.
  for (let i = 30; i >= 1; i--) {
    const t = 30 - i;
    const trends = Math.round(t < 14 ? 30 + t * 0.9 : 42 - (t - 14) * 1.0); // peaks two weeks out, then fades
    const views = Math.round(1_600_000 + t * 30_000);
    const pulse = Math.round(36 + Math.min(t, 14) * 0.5 - Math.max(0, t - 14) * 0.6);
    snaps.push({
      filmId: M, day: day(-71 - i), trailerViews: views, trailerLikes: Math.round(views * 0.028), trailerComments: Math.round(views * 0.0012),
      trendsIndex: trends, wikiViews7d: 2_100 + t * 40, sentimentPos: 47, sentimentNeu: 31, sentimentNeg: 22, commentsSampled: 180,
      pulse, pulseParts: parts(pulse), forecastLowCr: 2.9, forecastHighCr: 3.9, forecastRawMidCr: 3.4, calibrationFilms: 6,
    });
  }
  for (const n of [-60, -45, -30, -10]) snaps.push({
    filmId: M, day: day(n), trailerViews: 2_600_000, trailerLikes: 70_000, trailerComments: 3_000, trendsIndex: 9, wikiViews7d: 1_200,
    sentimentPos: 29, sentimentNeu: 30, sentimentNeg: 41, commentsSampled: 200, pulse: 21, pulseParts: parts(21), calibrationFilms: 6,
  });
  for (const p of peers) snaps.push({ filmId: id(p.tmdbId), day: day(-1), trailerViews: p.views, trendsIndex: 30, pulse: 55, pulseParts: parts(55), commentsSampled: 0 });
  await db.insert(s.snapshots).values(snaps);

  // ---- city search interest -------------------------------------------------------------------
  // Hero film: Hyderabad is hot, Bengaluru is a big Telugu market that hasn't heard of it yet.
  // A creator test ran in Visakhapatnam (days −12 to −2) against Vijayawada as the control.
  const ci: (typeof s.cityInterest.$inferInsert)[] = [];
  for (let i = 29; i >= 0; i--) {
    const t = 29 - i, d = day(-i);
    const inTest = i <= 12 && i >= 2, after = i < 2;
    ci.push(
      { filmId: H, day: d, city: "Hyderabad", value: 100 },
      { filmId: H, day: d, city: "Vijayawada", value: Math.round(62 + wave(t, 2.5)) },
      { filmId: H, day: d, city: "Visakhapatnam", value: Math.round(44 + wave(t + 3, 2.5) + (inTest ? (13 - i) * 1.8 : after ? 20 : 0)) },
      { filmId: H, day: d, city: "Bengaluru", value: Math.round(20 + wave(t + 5, 1.5) + t * 0.08) },
      { filmId: H, day: d, city: "Chennai", value: Math.round(17 + wave(t + 7, 1.2)) },
      { filmId: H, day: d, city: "Mumbai", value: Math.round(15 + wave(t + 9, 1)) },
    );
    ci.push(
      { filmId: F, day: d, city: "Delhi NCR", value: Math.round(70 + wave(t, 3)) },
      { filmId: F, day: d, city: "Lucknow", value: Math.round(100) },
      { filmId: F, day: d, city: "Mumbai", value: Math.round(28 + wave(t + 2, 2)) },
      { filmId: F, day: d, city: "Jaipur", value: Math.round(58 + wave(t + 4, 3)) },
    );
  }
  for (const n of [-60, -45, -30, -10]) ci.push(
    { filmId: M, day: day(n), city: "Kolhapur", value: 100 }, { filmId: M, day: day(n), city: "Pune", value: 41 },
    { filmId: M, day: day(n), city: "Mumbai", value: 24 }, { filmId: M, day: day(n), city: "Nashik", value: 35 },
  );
  await db.insert(s.cityInterest).values(ci);

  // Wikipedia by language for the hero film (last 16 days).
  const wiki: (typeof s.wikiPageviews.$inferInsert)[] = [];
  for (let i = 16; i >= 0; i--) {
    wiki.push({ filmId: H, lang: "te", day: day(-i), views: 1_100 + (16 - i) * 60 }, { filmId: H, lang: "en", day: day(-i), views: 700 + (16 - i) * 25 },
      { filmId: H, lang: "kn", day: day(-i), views: 90 + (16 - i) * 4 }, { filmId: H, lang: "hi", day: day(-i), views: 160 + (16 - i) * 9 });
  }
  await db.update(s.films).set({ wikiArticles: { te: "Samudra_Raaga", en: "Samudra_Raaga", kn: "Samudra_Raaga", hi: "Samudra_Raaga" } }).where(inArray(s.films.id, [H]));
  await db.insert(s.wikiPageviews).values(wiki);

  // Trailer reaction curve (comment timestamps).
  const curve = Array.from({ length: 38 }, (_, k) => Math.max(0, Math.round(6 + 4 * Math.sin(k / 3) + (k === 11 ? 38 : k === 12 ? 24 : 0) + (k === 24 ? 30 : 0) + (k === 33 ? 46 : k === 34 ? 30 : 0))));
  await db.insert(s.trailerReactions).values({
    filmId: H, durationSec: 150, bucketSec: 4, curve, mentions: curve.reduce((a, b) => a + b, 0),
    moments: [{ atSec: 132, label: "The boat-chase reveal", share: 19 }, { atSec: 44, label: "\"Samudram naadhi\" line", share: 16 }, { atSec: 96, label: "The title drop", share: 12 }],
  });

  // ---- producer workspace: hero film ----------------------------------------------------------
  await db.insert(s.filmFinancials).values([
    { userId: user.id, filmId: H, panIndia: true, terms: {} },
    { userId: user.id, filmId: F, panIndia: false, terms: {} },
    { userId: user.id, filmId: M, panIndia: false, terms: {} },
  ]);
  await db.insert(s.costLines).values([
    { userId: user.id, filmId: H, category: "Production", label: "Production", plannedCr: 24, actualCr: 25 },
    { userId: user.id, filmId: H, category: "Cast & crew", label: "Lead cast", plannedCr: 6 },
    { userId: user.id, filmId: H, category: "Marketing (P&A)", label: "Marketing", plannedCr: 5 },
    { userId: user.id, filmId: F, category: "Production", label: "Production", plannedCr: 14 },
    { userId: user.id, filmId: F, category: "Marketing (P&A)", label: "Marketing", plannedCr: 2.5 },
    { userId: user.id, filmId: M, category: "Production", label: "Production", plannedCr: 16, actualCr: 17.2 },
    { userId: user.id, filmId: M, category: "Marketing (P&A)", label: "Marketing", plannedCr: 1.1 },
  ]);
  await db.insert(s.revenueLines).values([
    { userId: user.id, filmId: H, kind: "ott", label: "OTT rights", amountCr: 18, status: "signed" },
    { userId: user.id, filmId: H, kind: "satellite", label: "Satellite rights", amountCr: 7, status: "expected" },
    { userId: user.id, filmId: H, kind: "music", label: "Music rights", amountCr: 2.5, status: "received" },
    { userId: user.id, filmId: F, kind: "ott", label: "OTT rights", amountCr: 6, status: "expected" },
    { userId: user.id, filmId: M, kind: "ott", label: "OTT rights", amountCr: 2.4, status: "signed" },
  ]);

  const [creatorTest, hoardings, punePush] = await db.insert(s.campaigns).values([
    { userId: user.id, filmId: H, name: "Local creator collabs · Visakhapatnam", channel: "influencers", city: "Visakhapatnam", status: "done", plannedLakh: 3, spentLakh: 3, trackingCode: "demo-vzg-01", startDay: day(-12), endDay: day(-2), source: "growth" },
    { userId: user.id, filmId: H, name: "Hoardings & transit branding · Hyderabad", channel: "outdoor", city: "Hyderabad", status: "live", plannedLakh: 12, spentLakh: 8, trackingCode: "demo-hyd-01", startDay: day(-6), endDay: day(27), source: "manual" },
    { userId: user.id, filmId: M, name: "Instagram ads · Pune", channel: "digital", city: "Pune", status: "done", plannedLakh: 18, spentLakh: 18, trackingCode: "demo-pune-01", startDay: day(-80), endDay: day(-64), source: "manual" },
    { userId: user.id, filmId: M, name: "FM radio contest · Kolhapur", channel: "tv_radio", city: "Kolhapur", status: "done", plannedLakh: 4, spentLakh: 4, trackingCode: "demo-klp-01", startDay: day(-78), endDay: day(-70), source: "manual" },
  ]).returning();
  const metrics: (typeof s.campaignMetrics.$inferInsert)[] = [];
  for (let i = 12; i >= 2; i--) metrics.push({ campaignId: creatorTest.id, day: day(-i), impressions: 61_000 + (12 - i) * 3_000, engagements: 5_200, bookings: 40 + (12 - i) * 4 });
  for (let i = 6; i >= 0; i--) metrics.push({ campaignId: hoardings.id, day: day(-i), impressions: 210_000, engagements: 0, bookings: 55 });
  for (let i = 80; i >= 64; i -= 2) metrics.push({ campaignId: punePush.id, day: day(-i), impressions: 140_000, engagements: 3_100, bookings: 12 });
  await db.insert(s.campaignMetrics).values(metrics);

  await db.insert(s.experiments).values({
    userId: user.id, filmId: H, campaignId: creatorTest.id, name: "Creators in Visakhapatnam", hypothesis: "Local creators raise search interest among young audiences.",
    segment: "youth", channel: "influencers", testCity: "Visakhapatnam", controlCity: "Vijayawada", metric: "buzz", budgetLakh: 3,
    startDay: day(-12), endDay: day(-2), predictedTickets: { low: 900, mid: 1400, high: 1900 }, features: { A: 52, D: 61, I: 48, C: 55, R: 65 },
    status: "approved", approvedAt: new Date(Date.parse(day(-13))),
  });

  // ---- the flop: box office and theatres --------------------------------------------------------
  const rel = flop.releaseDate;
  const relDay = (n: number) => new Date(Date.parse(rel + "T00:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
  const gross = [0.62, 0.88, 0.97, 0.31, 0.27, 0.24, 0.21, 0.12, 0.15, 0.17, 0.08, 0.07, 0.06, 0.05, 0.04, 0.04, 0.05, 0.03, 0.02, 0.02, 0.02];
  await db.insert(s.boxOffice).values(gross.map((g, k) => ({ filmId: M, day: relDay(k), grossCr: g })));
  const th: (typeof s.theatreStats.$inferInsert)[] = [];
  for (let k = 0; k < 14; k++) for (const [city, base] of [["Pune", 1], ["Kolhapur", 1.2], ["Mumbai", 0.8], ["Nashik", 0.9]] as const) {
    const w2 = k >= 7;
    th.push({ userId: user.id, filmId: M, day: relDay(k), city, slot: "all", screens: w2 ? 9 : 22, shows: Math.round((w2 ? 30 : 68) * base), occupancyPct: Math.round((w2 ? 13 : 37) * (city === "Kolhapur" ? 1.2 : 1) - (k % 7)) });
  }
  await db.insert(s.theatreStats).values(th);

  console.log(`Seeded demo: user ${DEMO_EMAIL}, films ${hero.title} (#${H}), ${family.title} (#${F}), ${flop.title} (#${M}).`);
}

main().then(() => client.end()).catch(async (e) => { console.error(e); await client.end(); process.exit(1); });

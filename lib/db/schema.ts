import {
  pgTable, serial, integer, text, timestamp, date, real, bigint, boolean, jsonb, uuid,
  primaryKey, uniqueIndex, index,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "producer"] }).notNull().default("producer"),
  // Lets this producer's campaign and test results train the shared models (parameters only,
  // pooled across at least three producers). Their own models train either way.
  shareLearning: boolean("share_learning").notNull().default(true),
  createdAt: createdAt(),
});

export const sessions = pgTable("sessions", {
  // SHA-256 of the cookie token; the raw token is never stored.
  id: text("id").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const films = pgTable("films", {
  id: serial("id").primaryKey(),
  tmdbId: integer("tmdb_id").notNull().unique(),
  title: text("title").notNull(),
  originalTitle: text("original_title"),
  language: text("language").notNull(), // ISO 639-1, e.g. "hi", "ta"
  genres: jsonb("genres").$type<string[]>().notNull().default([]),
  releaseDate: date("release_date", { mode: "string" }),
  overview: text("overview"),
  posterPath: text("poster_path"),
  backdropPath: text("backdrop_path"),
  trailerYoutubeId: text("trailer_youtube_id"),
  wikidataId: text("wikidata_id"),
  wikiArticles: jsonb("wiki_articles").$type<Record<string, string>>().notNull().default({}),
  trailerDurationSec: integer("trailer_duration_sec"),
  trailerPublishedAt: timestamp("trailer_published_at", { withTimezone: true }),
  tracked: boolean("tracked").notNull().default(true),
  lastRefreshedAt: timestamp("last_refreshed_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: createdAt(),
}, (t) => [index("films_release_idx").on(t.releaseDate)]);

/** One row per film per day (IST). Everything the dashboard charts comes from here. */
export const snapshots = pgTable("snapshots", {
  id: serial("id").primaryKey(),
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  trailerViews: bigint("trailer_views", { mode: "number" }),
  trailerLikes: bigint("trailer_likes", { mode: "number" }),
  trailerComments: bigint("trailer_comments", { mode: "number" }),
  trendsIndex: integer("trends_index"),
  wikiViews7d: integer("wiki_views_7d"), // human Wikipedia pageviews, all tracked languages, last 7 days
  sentimentPos: real("sentiment_pos"),
  sentimentNeu: real("sentiment_neu"),
  sentimentNeg: real("sentiment_neg"),
  commentsSampled: integer("comments_sampled").notNull().default(0),
  pulse: integer("pulse").notNull(),
  pulseParts: jsonb("pulse_parts").$type<Record<string, number>>().notNull().default({}),
  forecastLowCr: real("forecast_low_cr"),
  forecastHighCr: real("forecast_high_cr"),
  forecastRawMidCr: real("forecast_raw_mid_cr"), // before calibration, so recalibration never compounds
  calibrationFilms: integer("calibration_films").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("snapshots_film_day_uq").on(t.filmId, t.day)]);

export const cityInterest = pgTable("city_interest", {
  id: serial("id").primaryKey(),
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  city: text("city").notNull(),
  value: integer("value").notNull(), // Google Trends 0–100
}, (t) => [uniqueIndex("city_film_day_city_uq").on(t.filmId, t.day, t.city)]);

/** Daily human Wikipedia pageviews per language edition, a public proxy for regional interest. */
export const wikiPageviews = pgTable("wiki_pageviews", {
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  lang: text("lang").notNull(),
  day: date("day", { mode: "string" }).notNull(),
  views: integer("views").notNull(),
}, (t) => [primaryKey({ columns: [t.filmId, t.lang, t.day] })]);

export type Moment = { atSec: number; label: string; share: number };

/** Audience reaction across the trailer, built from timestamps viewers write in comments. */
export const trailerReactions = pgTable("trailer_reactions", {
  filmId: integer("film_id").primaryKey().references(() => films.id, { onDelete: "cascade" }),
  durationSec: integer("duration_sec").notNull(),
  bucketSec: integer("bucket_sec").notNull(),
  curve: jsonb("curve").$type<number[]>().notNull(),
  moments: jsonb("moments").$type<Moment[]>().notNull(),
  mentions: integer("mentions").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});

export const boxOffice = pgTable("box_office", {
  id: serial("id").primaryKey(),
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  grossCr: real("gross_cr").notNull(), // all-India gross for that day, ₹ crore
  note: text("note"),
  enteredBy: uuid("entered_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("box_office_film_day_uq").on(t.filmId, t.day)]);

export const campaignIdeas = pgTable("campaign_ideas", {
  id: serial("id").primaryKey(),
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  batchId: uuid("batch_id").notNull(),
  channel: text("channel").notNull(),
  idea: text("idea").notNull(),
  reach: text("reach").notNull(),
  cost: text("cost").notNull(),
  confidence: text("confidence", { enum: ["High", "Medium", "Low"] }).notNull(),
  model: text("model").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("campaign_film_idx").on(t.filmId)]);

export const watchlist = pgTable("watchlist", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.userId, t.filmId] })]);

export const jobRuns = pgTable("job_runs", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  status: text("status", { enum: ["running", "ok", "partial", "failed"] }).notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

export type User = typeof users.$inferSelect;
export type Film = typeof films.$inferSelect;
export type Snapshot = typeof snapshots.$inferSelect;

/** Sign-in and sign-up attempts, for rate limiting by email and by IP. */
export const authAttempts = pgTable("auth_attempts", {
  id: serial("id").primaryKey(),
  key: text("key").notNull(), // "email:..." or "ip:..."
  succeeded: boolean("succeeded").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("auth_attempts_key_at_idx").on(t.key, t.at)]);

// ---- Profit & Marketing Intelligence ------------------------------------------------
// Everything below is private to the producer who enters it: a film is shared, but each
// user's budgets, deals, campaigns and plans for it are their own (userId on every row).

const owner = () => uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" });
const filmRef = () => integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" });

/** Per-producer financial assumptions for a film (revenue-share terms, scenario multiples). */
export const filmFinancials = pgTable("film_financials", {
  userId: owner(),
  filmId: filmRef(),
  terms: jsonb("terms").$type<Record<string, unknown>>().notNull().default({}),
  expectedLifetimeCr: real("expected_lifetime_cr"),
  panIndia: boolean("pan_india").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.userId, t.filmId] })]);

export const costLines = pgTable("cost_lines", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  category: text("category").notNull(),
  label: text("label").notNull(),
  plannedCr: real("planned_cr").notNull(),
  actualCr: real("actual_cr"),
  createdAt: createdAt(),
}, (t) => [index("cost_lines_user_film_idx").on(t.userId, t.filmId)]);

export const partners = pgTable("partners", {
  id: serial("id").primaryKey(),
  kind: text("kind", { enum: ["creator", "agency", "brand"] }).notNull(),
  name: text("name").notNull(),
  url: text("url"),
  cities: jsonb("cities").$type<string[]>().notNull().default([]),
  languages: jsonb("languages").$type<string[]>().notNull().default([]),
  categories: jsonb("categories").$type<string[]>().notNull().default([]),
  audienceTags: jsonb("audience_tags").$type<string[]>().notNull().default([]),
  followers: bigint("followers", { mode: "number" }),
  avgViews: bigint("avg_views", { mode: "number" }),
  avgLikes: bigint("avg_likes", { mode: "number" }),
  avgComments: bigint("avg_comments", { mode: "number" }),
  costLakhMin: real("cost_lakh_min"),
  costLakhMax: real("cost_lakh_max"),
  contact: text("contact"),
  notes: text("notes"),
  verified: boolean("verified").notNull().default(false),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("partners_kind_idx").on(t.kind)]);

export const revenueLines = pgTable("revenue_lines", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  kind: text("kind").notNull(), // ott, satellite, music, overseas, brand, dubbing, other
  label: text("label").notNull(),
  amountCr: real("amount_cr").notNull(),
  status: text("status", { enum: ["expected", "signed", "received"] }).notNull().default("expected"),
  partnerId: integer("partner_id").references(() => partners.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("revenue_lines_user_film_idx").on(t.userId, t.filmId)]);

export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  name: text("name").notNull(),
  channel: text("channel").notNull(),
  city: text("city"),
  partnerId: integer("partner_id").references(() => partners.id, { onDelete: "set null" }),
  status: text("status", { enum: ["draft", "approved", "live", "done"] }).notNull().default("draft"),
  plannedLakh: real("planned_lakh").notNull().default(0),
  spentLakh: real("spent_lakh").notNull().default(0),
  destinationUrl: text("destination_url"),
  trackingCode: text("tracking_code").notNull().unique(),
  variantGroup: text("variant_group"),
  creative: text("creative"),
  deliverablesTotal: integer("deliverables_total").notNull().default(0),
  deliverablesDone: integer("deliverables_done").notNull().default(0),
  startDay: date("start_day", { mode: "string" }),
  endDay: date("end_day", { mode: "string" }),
  source: text("source", { enum: ["manual", "optimizer", "autopilot", "playbook", "growth"] }).notNull().default("manual"),
  notes: text("notes"),
  createdAt: createdAt(),
}, (t) => [index("campaigns_user_film_idx").on(t.userId, t.filmId)]);

export const campaignMetrics = pgTable("campaign_metrics", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  impressions: bigint("impressions", { mode: "number" }).notNull().default(0),
  engagements: bigint("engagements", { mode: "number" }).notNull().default(0),
  bookings: integer("bookings").notNull().default(0),
  ticketRevenueLakh: real("ticket_revenue_lakh"),
}, (t) => [uniqueIndex("campaign_metrics_day_uq").on(t.campaignId, t.day)]);

/** One row per click on a MoviePulse tracking link. No IP or user agent is stored. */
export const linkClicks = pgTable("link_clicks", {
  id: serial("id").primaryKey(),
  campaignId: integer("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  city: text("city"),
  referrer: text("referrer"),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("link_clicks_campaign_idx").on(t.campaignId, t.day)]);

/** Funnel numbers the team enters from YouTube Studio or ticketing reports. city "" = all India. */
export const funnelEntries = pgTable("funnel_entries", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  day: date("day", { mode: "string" }).notNull(),
  stage: text("stage", { enum: ["retention", "visits", "tickets"] }).notNull(),
  city: text("city").notNull().default(""),
  value: real("value").notNull(),
}, (t) => [uniqueIndex("funnel_entries_uq").on(t.userId, t.filmId, t.day, t.stage, t.city)]);

export const theatreStats = pgTable("theatre_stats", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  day: date("day", { mode: "string" }).notNull(),
  city: text("city").notNull(),
  slot: text("slot", { enum: ["all", "morning", "afternoon", "evening", "night"] }).notNull().default("all"),
  screens: integer("screens").notNull(),
  shows: integer("shows").notNull(),
  occupancyPct: real("occupancy_pct").notNull(),
}, (t) => [uniqueIndex("theatre_stats_uq").on(t.userId, t.filmId, t.day, t.city, t.slot)]);

export const competitorSets = pgTable("competitor_sets", {
  userId: owner(),
  filmId: filmRef(),
  competitorId: integer("competitor_id").notNull().references(() => films.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.userId, t.filmId, t.competitorId] })]);

/** Promotional moves seen from competing films (logged by the team). */
export const competitorActivities = pgTable("competitor_activities", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(), // the competitor film
  day: date("day", { mode: "string" }).notNull(),
  channel: text("channel").notNull(),
  description: text("description").notNull(),
  createdAt: createdAt(),
}, (t) => [index("competitor_activities_film_idx").on(t.filmId)]);

/** Saved AI output: trailer advice, proposals and autopilot plans. */
export const aiOutputs = pgTable("ai_outputs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: owner(),
  filmId: filmRef(),
  kind: text("kind", { enum: ["trailer", "creator_proposal", "brand_proposal", "autopilot", "city_brief"] }).notNull(),
  status: text("status", { enum: ["draft", "approved"] }).notNull().default("draft"),
  inputs: jsonb("inputs").$type<Record<string, unknown>>().notNull().default({}),
  content: jsonb("content").$type<Record<string, unknown>>().notNull(),
  model: text("model"),
  createdAt: createdAt(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
}, (t) => [index("ai_outputs_user_film_idx").on(t.userId, t.filmId, t.kind)]);

export type Campaign = typeof campaigns.$inferSelect;
export type Partner = typeof partners.$inferSelect;

// ---- Connected accounts ----------------------------------------------------------------
// A producer connects their own film or studio account. Tokens are encrypted (lib/crypto.ts)
// and the account's numbers stay private to that producer, like the rest of the workspace.

export const socialAccounts = pgTable("social_accounts", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  platform: text("platform", { enum: ["instagram"] }).notNull(),
  externalId: text("external_id").notNull(),
  username: text("username").notNull(),
  tokenSealed: text("token_sealed").notNull(),
  tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("social_accounts_user_film_platform_uq").on(t.userId, t.filmId, t.platform)]);

export type IgCity = { city: string; value: number };
export type IgPostRow = { id: string; caption: string; type: string; at: string; permalink: string | null; likes: number | null; comments: number | null };

export const socialSnapshots = pgTable("social_snapshots", {
  accountId: integer("account_id").notNull().references(() => socialAccounts.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  followers: integer("followers"),
  reach7d: integer("reach_7d"),
  views7d: integer("views_7d"),
  interactions7d: integer("interactions_7d"),
  engaged7d: integer("engaged_7d"),
  cityBasis: text("city_basis", { enum: ["engaged", "followers"] }),
  cities: jsonb("cities").$type<IgCity[]>().notNull().default([]),
  posts: jsonb("posts").$type<IgPostRow[]>().notNull().default([]),
}, (t) => [primaryKey({ columns: [t.accountId, t.day] })]);

export type SocialAccount = typeof socialAccounts.$inferSelect;

// ---- Reddit chatter via Monid (optional, beta) -------------------------------------------
// Aggregates only: counts, sentiment split and the top threads (title, link, scores). No
// usernames or comment text are stored.

export type RedditThread = { title: string; url: string; subreddit: string; likes: number; comments: number; postedAt: string | null };

export const redditBuzz = pgTable("reddit_buzz", {
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  posts: integer("posts").notNull(), // matching posts in the last month
  comments: integer("comments").notNull(), // total comments on those posts
  likes: integer("likes").notNull(), // total score on those posts
  sentimentPos: real("sentiment_pos"),
  sentimentNeu: real("sentiment_neu"),
  sentimentNeg: real("sentiment_neg"),
  commentsSampled: integer("comments_sampled").notNull().default(0),
  subreddits: jsonb("subreddits").$type<{ name: string; posts: number }[]>().notNull().default([]),
  threads: jsonb("threads").$type<RedditThread[]>().notNull().default([]),
}, (t) => [primaryKey({ columns: [t.filmId, t.day] })]);

/** Calls made to metered or rate-limited APIs, per UTC day, so the job stays inside free tiers. */
export const apiUsage = pgTable("api_usage", {
  day: date("day", { mode: "string" }).notNull(),
  source: text("source").notNull(),
  calls: integer("calls").notNull().default(0),
}, (t) => [primaryKey({ columns: [t.day, t.source] })]);

// ---- Ticket-sales reports (producer-uploaded) ------------------------------------------------
// Daily reports a producer or distributor already receives from ticketing partners or cinemas.
// Each row is a snapshot: as of reportDay, `tickets` were sold for shows on showDate.
// Private to the uploader, like the rest of the workspace.

export const ticketImports = pgTable("ticket_imports", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  fileName: text("file_name").notNull(),
  source: text("source", { enum: ["bookmyshow", "district", "exhibitor", "other"] }).notNull(),
  reportDay: date("report_day", { mode: "string" }).notNull(),
  rows: integer("rows").notNull(),
  skipped: integer("skipped").notNull().default(0),
  createdAt: createdAt(),
});

export const ticketSales = pgTable("ticket_sales", {
  id: serial("id").primaryKey(),
  importId: integer("import_id").notNull().references(() => ticketImports.id, { onDelete: "cascade" }),
  userId: owner(),
  filmId: filmRef(),
  source: text("source", { enum: ["bookmyshow", "district", "exhibitor", "other"] }).notNull(),
  reportDay: date("report_day", { mode: "string" }).notNull(),
  showDate: date("show_date", { mode: "string" }).notNull(),
  city: text("city").notNull(),
  cinema: text("cinema").notNull().default(""),
  screens: integer("screens"),
  shows: integer("shows"),
  seats: integer("seats"),
  tickets: integer("tickets"),
  grossInr: real("gross_inr"),
  occupancyPct: real("occupancy_pct"),
}, (t) => [
  uniqueIndex("ticket_sales_uq").on(t.userId, t.filmId, t.source, t.reportDay, t.showDate, t.city, t.cinema),
  index("ticket_sales_film_idx").on(t.userId, t.filmId, t.showDate),
]);

// Growth-engine incrementality tests: one campaign city vs a similar control city.
export const experiments = pgTable("experiments", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  campaignId: integer("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  hypothesis: text("hypothesis").notNull().default(""),
  segment: text("segment"),
  channel: text("channel").notNull(),
  testCity: text("test_city").notNull(),
  controlCity: text("control_city").notNull(),
  metric: text("metric", { enum: ["buzz", "bookings"] }).notNull(),
  budgetLakh: real("budget_lakh").notNull().default(0),
  startDay: date("start_day", { mode: "string" }).notNull(),
  endDay: date("end_day", { mode: "string" }).notNull(),
  predictedTickets: jsonb("predicted_tickets").$type<{ low: number; mid: number; high: number } | null>(),
  // City Opportunity Score parts when the test was set up: training data for the score's weights.
  features: jsonb("features").$type<{ A: number; D: number; I: number; C: number; R: number } | null>(),
  status: text("status", { enum: ["pending", "approved", "stopped"] }).notNull().default("pending"),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("experiments_user_film_idx").on(t.userId, t.filmId)]);

// ---- Actor Intelligence ---------------------------------------------------------------------

/** People from TMDB credits. Shared across films and producers (public data). */
export const actors = pgTable("actors", {
  id: serial("id").primaryKey(),
  tmdbId: integer("tmdb_id").notNull().unique(),
  name: text("name").notNull(),
  profilePath: text("profile_path"),
  wikidataId: text("wikidata_id"),
  wikiArticles: jsonb("wiki_articles").$type<Record<string, string>>().notNull().default({}),
  wikiCheckedDay: date("wiki_checked_day", { mode: "string" }),
  createdAt: createdAt(),
});

/** Billed cast of a film, in TMDB credit order (0 = top billing). */
export const filmCast = pgTable("film_cast", {
  filmId: integer("film_id").notNull().references(() => films.id, { onDelete: "cascade" }),
  actorId: integer("actor_id").notNull().references(() => actors.id, { onDelete: "cascade" }),
  billing: integer("billing").notNull(),
  character: text("character"),
}, (t) => [primaryKey({ columns: [t.filmId, t.actorId] }), index("film_cast_actor_idx").on(t.actorId)]);

/** Daily human Wikipedia pageviews of an actor's article per language edition. */
export const actorPageviews = pgTable("actor_pageviews", {
  actorId: integer("actor_id").notNull().references(() => actors.id, { onDelete: "cascade" }),
  lang: text("lang").notNull(),
  day: date("day", { mode: "string" }).notNull(),
  views: integer("views").notNull(),
}, (t) => [primaryKey({ columns: [t.actorId, t.lang, t.day] })]);

// ---- Training --------------------------------------------------------------------------------

/**
 * Versions of trained parameters. scope "global" is pooled across producers who allow it;
 * scope "producer" is trained on one producer's own results (userId set). One active version
 * per (name, scope, userId); older ones are kept for rollback.
 */
export const modelVersions = pgTable("model_versions", {
  id: serial("id").primaryKey(),
  name: text("name", { enum: ["channel_benchmarks", "impact_calibration", "cos_weights", "cause_weights", "flop_risk", "legs_multiple"] }).notNull(),
  scope: text("scope", { enum: ["global", "producer"] }).notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  params: jsonb("params").$type<Record<string, unknown>>().notNull(),
  metrics: jsonb("metrics").$type<{ samples: number; producers: number; before: number | null; after: number | null; improved: boolean; note: string }>().notNull(),
  status: text("status", { enum: ["active", "rejected", "retired"] }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("model_versions_lookup_idx").on(t.name, t.scope, t.userId, t.status)]);

// ---- Box Office Autopsy ----------------------------------------------------------------------

/**
 * One autopsy per producer and film, recomputed on demand. `features` (pre-release signals) and
 * `isFlop` train the flop-risk model; `feedback` (producer confirms or rejects each cause) trains
 * the cause weights; `multiple` (lifetime ÷ opening of a finished run) trains the legs multiple.
 */
export const filmAutopsies = pgTable("film_autopsies", {
  id: serial("id").primaryKey(),
  userId: owner(),
  filmId: filmRef(),
  language: text("language").notNull(),
  recoveryPct: integer("recovery_pct").notNull(),
  isFlop: boolean("is_flop").notNull(),
  runFinished: boolean("run_finished").notNull(),
  multiple: real("multiple"),
  features: jsonb("features").$type<Record<string, number | null>>().notNull(),
  causes: jsonb("causes").$type<{ key: string; strength: number; lossSharePct: number }[]>().notNull(),
  feedback: jsonb("feedback").$type<Record<string, "confirmed" | "rejected">>().notNull().default({}),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("film_autopsies_uq").on(t.userId, t.filmId)]);

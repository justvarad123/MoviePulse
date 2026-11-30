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

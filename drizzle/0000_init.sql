CREATE TABLE "box_office" (
	"id" serial PRIMARY KEY NOT NULL,
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"gross_cr" real NOT NULL,
	"note" text,
	"entered_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "campaign_ideas" (
	"id" serial PRIMARY KEY NOT NULL,
	"film_id" integer NOT NULL,
	"batch_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"idea" text NOT NULL,
	"reach" text NOT NULL,
	"cost" text NOT NULL,
	"confidence" text NOT NULL,
	"model" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "city_interest" (
	"id" serial PRIMARY KEY NOT NULL,
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"city" text NOT NULL,
	"value" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "films" (
	"id" serial PRIMARY KEY NOT NULL,
	"tmdb_id" integer NOT NULL,
	"title" text NOT NULL,
	"original_title" text,
	"language" text NOT NULL,
	"genres" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"release_date" date,
	"overview" text,
	"poster_path" text,
	"backdrop_path" text,
	"trailer_youtube_id" text,
	"trailer_duration_sec" integer,
	"trailer_published_at" timestamp with time zone,
	"tracked" boolean DEFAULT true NOT NULL,
	"last_refreshed_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "films_tmdb_id_unique" UNIQUE("tmdb_id")
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"trailer_views" bigint,
	"trailer_likes" bigint,
	"trailer_comments" bigint,
	"trends_index" integer,
	"sentiment_pos" real,
	"sentiment_neu" real,
	"sentiment_neg" real,
	"comments_sampled" integer DEFAULT 0 NOT NULL,
	"pulse" integer NOT NULL,
	"pulse_parts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"forecast_low_cr" real,
	"forecast_high_cr" real,
	"forecast_raw_mid_cr" real,
	"calibration_films" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "trailer_reactions" (
	"film_id" integer PRIMARY KEY NOT NULL,
	"duration_sec" integer NOT NULL,
	"bucket_sec" integer NOT NULL,
	"curve" jsonb NOT NULL,
	"moments" jsonb NOT NULL,
	"mentions" integer NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" text DEFAULT 'producer' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "watchlist" (
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "watchlist_user_id_film_id_pk" PRIMARY KEY("user_id","film_id")
);
--> statement-breakpoint
ALTER TABLE "box_office" ADD CONSTRAINT "box_office_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "box_office" ADD CONSTRAINT "box_office_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_ideas" ADD CONSTRAINT "campaign_ideas_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_ideas" ADD CONSTRAINT "campaign_ideas_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "city_interest" ADD CONSTRAINT "city_interest_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snapshots" ADD CONSTRAINT "snapshots_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trailer_reactions" ADD CONSTRAINT "trailer_reactions_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist" ADD CONSTRAINT "watchlist_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "watchlist" ADD CONSTRAINT "watchlist_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "box_office_film_day_uq" ON "box_office" USING btree ("film_id","day");--> statement-breakpoint
CREATE INDEX "campaign_film_idx" ON "campaign_ideas" USING btree ("film_id");--> statement-breakpoint
CREATE UNIQUE INDEX "city_film_day_city_uq" ON "city_interest" USING btree ("film_id","day","city");--> statement-breakpoint
CREATE INDEX "films_release_idx" ON "films" USING btree ("release_date");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "snapshots_film_day_uq" ON "snapshots" USING btree ("film_id","day");
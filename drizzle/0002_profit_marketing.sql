CREATE TABLE "ai_outputs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"inputs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"content" jsonb NOT NULL,
	"model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "campaign_metrics" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"day" date NOT NULL,
	"impressions" bigint DEFAULT 0 NOT NULL,
	"engagements" bigint DEFAULT 0 NOT NULL,
	"bookings" integer DEFAULT 0 NOT NULL,
	"ticket_revenue_lakh" real
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"name" text NOT NULL,
	"channel" text NOT NULL,
	"city" text,
	"partner_id" integer,
	"status" text DEFAULT 'draft' NOT NULL,
	"planned_lakh" real DEFAULT 0 NOT NULL,
	"spent_lakh" real DEFAULT 0 NOT NULL,
	"destination_url" text,
	"tracking_code" text NOT NULL,
	"variant_group" text,
	"creative" text,
	"deliverables_total" integer DEFAULT 0 NOT NULL,
	"deliverables_done" integer DEFAULT 0 NOT NULL,
	"start_day" date,
	"end_day" date,
	"source" text DEFAULT 'manual' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaigns_tracking_code_unique" UNIQUE("tracking_code")
);
--> statement-breakpoint
CREATE TABLE "competitor_activities" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"channel" text NOT NULL,
	"description" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "competitor_sets" (
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"competitor_id" integer NOT NULL,
	CONSTRAINT "competitor_sets_user_id_film_id_competitor_id_pk" PRIMARY KEY("user_id","film_id","competitor_id")
);
--> statement-breakpoint
CREATE TABLE "cost_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"category" text NOT NULL,
	"label" text NOT NULL,
	"planned_cr" real NOT NULL,
	"actual_cr" real,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "film_financials" (
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"terms" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"expected_lifetime_cr" real,
	"pan_india" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "film_financials_user_id_film_id_pk" PRIMARY KEY("user_id","film_id")
);
--> statement-breakpoint
CREATE TABLE "funnel_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"stage" text NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"value" real NOT NULL
);
--> statement-breakpoint
CREATE TABLE "link_clicks" (
	"id" serial PRIMARY KEY NOT NULL,
	"campaign_id" integer NOT NULL,
	"day" date NOT NULL,
	"city" text,
	"referrer" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"url" text,
	"cities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"languages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"categories" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"audience_tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"followers" bigint,
	"avg_views" bigint,
	"avg_likes" bigint,
	"avg_comments" bigint,
	"cost_lakh_min" real,
	"cost_lakh_max" real,
	"contact" text,
	"notes" text,
	"verified" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revenue_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"amount_cr" real NOT NULL,
	"status" text DEFAULT 'expected' NOT NULL,
	"partner_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "theatre_stats" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"city" text NOT NULL,
	"slot" text DEFAULT 'all' NOT NULL,
	"screens" integer NOT NULL,
	"shows" integer NOT NULL,
	"occupancy_pct" real NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_outputs" ADD CONSTRAINT "ai_outputs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_outputs" ADD CONSTRAINT "ai_outputs_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_metrics" ADD CONSTRAINT "campaign_metrics_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitor_activities" ADD CONSTRAINT "competitor_activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitor_activities" ADD CONSTRAINT "competitor_activities_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitor_sets" ADD CONSTRAINT "competitor_sets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitor_sets" ADD CONSTRAINT "competitor_sets_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitor_sets" ADD CONSTRAINT "competitor_sets_competitor_id_films_id_fk" FOREIGN KEY ("competitor_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_lines" ADD CONSTRAINT "cost_lines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cost_lines" ADD CONSTRAINT "cost_lines_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_financials" ADD CONSTRAINT "film_financials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_financials" ADD CONSTRAINT "film_financials_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funnel_entries" ADD CONSTRAINT "funnel_entries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "funnel_entries" ADD CONSTRAINT "funnel_entries_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "link_clicks" ADD CONSTRAINT "link_clicks_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revenue_lines" ADD CONSTRAINT "revenue_lines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revenue_lines" ADD CONSTRAINT "revenue_lines_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revenue_lines" ADD CONSTRAINT "revenue_lines_partner_id_partners_id_fk" FOREIGN KEY ("partner_id") REFERENCES "public"."partners"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theatre_stats" ADD CONSTRAINT "theatre_stats_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "theatre_stats" ADD CONSTRAINT "theatre_stats_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_outputs_user_film_idx" ON "ai_outputs" USING btree ("user_id","film_id","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_metrics_day_uq" ON "campaign_metrics" USING btree ("campaign_id","day");--> statement-breakpoint
CREATE INDEX "campaigns_user_film_idx" ON "campaigns" USING btree ("user_id","film_id");--> statement-breakpoint
CREATE INDEX "competitor_activities_film_idx" ON "competitor_activities" USING btree ("film_id");--> statement-breakpoint
CREATE INDEX "cost_lines_user_film_idx" ON "cost_lines" USING btree ("user_id","film_id");--> statement-breakpoint
CREATE UNIQUE INDEX "funnel_entries_uq" ON "funnel_entries" USING btree ("user_id","film_id","day","stage","city");--> statement-breakpoint
CREATE INDEX "link_clicks_campaign_idx" ON "link_clicks" USING btree ("campaign_id","day");--> statement-breakpoint
CREATE INDEX "partners_kind_idx" ON "partners" USING btree ("kind");--> statement-breakpoint
CREATE INDEX "revenue_lines_user_film_idx" ON "revenue_lines" USING btree ("user_id","film_id");--> statement-breakpoint
CREATE UNIQUE INDEX "theatre_stats_uq" ON "theatre_stats" USING btree ("user_id","film_id","day","city","slot");
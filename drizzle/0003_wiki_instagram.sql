CREATE TABLE "social_accounts" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"platform" text NOT NULL,
	"external_id" text NOT NULL,
	"username" text NOT NULL,
	"token_sealed" text NOT NULL,
	"token_expires_at" timestamp with time zone,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_snapshots" (
	"account_id" integer NOT NULL,
	"day" date NOT NULL,
	"followers" integer,
	"reach_7d" integer,
	"views_7d" integer,
	"interactions_7d" integer,
	"engaged_7d" integer,
	"city_basis" text,
	"cities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"posts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "social_snapshots_account_id_day_pk" PRIMARY KEY("account_id","day")
);
--> statement-breakpoint
CREATE TABLE "wiki_pageviews" (
	"film_id" integer NOT NULL,
	"lang" text NOT NULL,
	"day" date NOT NULL,
	"views" integer NOT NULL,
	CONSTRAINT "wiki_pageviews_film_id_lang_day_pk" PRIMARY KEY("film_id","lang","day")
);
--> statement-breakpoint
ALTER TABLE "films" ADD COLUMN "wikidata_id" text;--> statement-breakpoint
ALTER TABLE "films" ADD COLUMN "wiki_articles" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "snapshots" ADD COLUMN "wiki_views_7d" integer;--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_snapshots" ADD CONSTRAINT "social_snapshots_account_id_social_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."social_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wiki_pageviews" ADD CONSTRAINT "wiki_pageviews_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_accounts_user_film_platform_uq" ON "social_accounts" USING btree ("user_id","film_id","platform");
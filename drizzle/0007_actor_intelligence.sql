CREATE TABLE "actor_pageviews" (
	"actor_id" integer NOT NULL,
	"lang" text NOT NULL,
	"day" date NOT NULL,
	"views" integer NOT NULL,
	CONSTRAINT "actor_pageviews_actor_id_lang_day_pk" PRIMARY KEY("actor_id","lang","day")
);
--> statement-breakpoint
CREATE TABLE "actors" (
	"id" serial PRIMARY KEY NOT NULL,
	"tmdb_id" integer NOT NULL,
	"name" text NOT NULL,
	"profile_path" text,
	"wikidata_id" text,
	"wiki_articles" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"wiki_checked_day" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actors_tmdb_id_unique" UNIQUE("tmdb_id")
);
--> statement-breakpoint
CREATE TABLE "film_cast" (
	"film_id" integer NOT NULL,
	"actor_id" integer NOT NULL,
	"billing" integer NOT NULL,
	"character" text,
	CONSTRAINT "film_cast_film_id_actor_id_pk" PRIMARY KEY("film_id","actor_id")
);
--> statement-breakpoint
ALTER TABLE "actor_pageviews" ADD CONSTRAINT "actor_pageviews_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_cast" ADD CONSTRAINT "film_cast_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_cast" ADD CONSTRAINT "film_cast_actor_id_actors_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."actors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "film_cast_actor_idx" ON "film_cast" USING btree ("actor_id");
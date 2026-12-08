CREATE TABLE "api_usage" (
	"day" date NOT NULL,
	"source" text NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "api_usage_day_source_pk" PRIMARY KEY("day","source")
);
--> statement-breakpoint
CREATE TABLE "reddit_buzz" (
	"film_id" integer NOT NULL,
	"day" date NOT NULL,
	"posts" integer NOT NULL,
	"comments" integer NOT NULL,
	"likes" integer NOT NULL,
	"sentiment_pos" real,
	"sentiment_neu" real,
	"sentiment_neg" real,
	"comments_sampled" integer DEFAULT 0 NOT NULL,
	"subreddits" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"threads" jsonb DEFAULT '[]'::jsonb NOT NULL,
	CONSTRAINT "reddit_buzz_film_id_day_pk" PRIMARY KEY("film_id","day")
);
--> statement-breakpoint
ALTER TABLE "reddit_buzz" ADD CONSTRAINT "reddit_buzz_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;
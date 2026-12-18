CREATE TABLE "film_autopsies" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"language" text NOT NULL,
	"recovery_pct" integer NOT NULL,
	"is_flop" boolean NOT NULL,
	"run_finished" boolean NOT NULL,
	"multiple" real,
	"features" jsonb NOT NULL,
	"causes" jsonb NOT NULL,
	"feedback" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "film_autopsies" ADD CONSTRAINT "film_autopsies_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "film_autopsies" ADD CONSTRAINT "film_autopsies_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "film_autopsies_uq" ON "film_autopsies" USING btree ("user_id","film_id");
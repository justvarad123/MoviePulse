CREATE TABLE "experiments" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"campaign_id" integer,
	"name" text NOT NULL,
	"hypothesis" text DEFAULT '' NOT NULL,
	"segment" text,
	"channel" text NOT NULL,
	"test_city" text NOT NULL,
	"control_city" text NOT NULL,
	"metric" text NOT NULL,
	"budget_lakh" real DEFAULT 0 NOT NULL,
	"start_day" date NOT NULL,
	"end_day" date NOT NULL,
	"predicted_tickets" jsonb,
	"status" text DEFAULT 'pending' NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "experiments" ADD CONSTRAINT "experiments_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "experiments_user_film_idx" ON "experiments" USING btree ("user_id","film_id");
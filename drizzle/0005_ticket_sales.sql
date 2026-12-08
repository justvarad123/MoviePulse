CREATE TABLE "ticket_imports" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"file_name" text NOT NULL,
	"source" text NOT NULL,
	"report_day" date NOT NULL,
	"rows" integer NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ticket_sales" (
	"id" serial PRIMARY KEY NOT NULL,
	"import_id" integer NOT NULL,
	"user_id" uuid NOT NULL,
	"film_id" integer NOT NULL,
	"source" text NOT NULL,
	"report_day" date NOT NULL,
	"show_date" date NOT NULL,
	"city" text NOT NULL,
	"cinema" text DEFAULT '' NOT NULL,
	"screens" integer,
	"shows" integer,
	"seats" integer,
	"tickets" integer,
	"gross_inr" real,
	"occupancy_pct" real
);
--> statement-breakpoint
ALTER TABLE "ticket_imports" ADD CONSTRAINT "ticket_imports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_imports" ADD CONSTRAINT "ticket_imports_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_sales" ADD CONSTRAINT "ticket_sales_import_id_ticket_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."ticket_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_sales" ADD CONSTRAINT "ticket_sales_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_sales" ADD CONSTRAINT "ticket_sales_film_id_films_id_fk" FOREIGN KEY ("film_id") REFERENCES "public"."films"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ticket_sales_uq" ON "ticket_sales" USING btree ("user_id","film_id","source","report_day","show_date","city","cinema");--> statement-breakpoint
CREATE INDEX "ticket_sales_film_idx" ON "ticket_sales" USING btree ("user_id","film_id","show_date");
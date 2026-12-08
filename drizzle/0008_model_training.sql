CREATE TABLE "model_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"scope" text NOT NULL,
	"user_id" uuid,
	"version" integer NOT NULL,
	"params" jsonb NOT NULL,
	"metrics" jsonb NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "experiments" ADD COLUMN "features" jsonb;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "share_learning" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "model_versions" ADD CONSTRAINT "model_versions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "model_versions_lookup_idx" ON "model_versions" USING btree ("name","scope","user_id","status");
-- Baseline : idempotente car des bases existantes ont déjà cette table, créée au démarrage
-- par l'ancien code (mêmes colonnes). Les migrations suivantes ne doivent pas l'être.
CREATE TABLE IF NOT EXISTS "recipes" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"synopsis" text NOT NULL,
	"category" text NOT NULL,
	"image_url" text NOT NULL,
	"banner_url" text,
	"prep_time_minutes" integer NOT NULL,
	"cook_time_minutes" integer NOT NULL,
	"servings" integer NOT NULL,
	"difficulty" text NOT NULL,
	"match_percentage" integer DEFAULT 98 NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"calories_per_serving" integer,
	"is_favorite" boolean DEFAULT false NOT NULL,
	"ingredients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recipes_created_at_idx" ON "recipes" USING btree ("created_at" DESC NULLS LAST);
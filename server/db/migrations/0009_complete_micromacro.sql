ALTER TABLE "recipe_comments" ADD COLUMN "hidden_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "hidden_at" timestamp (3) with time zone;--> statement-breakpoint
CREATE INDEX "recipe_comments_hidden_at_idx" ON "recipe_comments" USING btree ("hidden_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "recipe_comments"."hidden_at" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "recipes_hidden_at_idx" ON "recipes" USING btree ("hidden_at" DESC NULLS LAST,"id" DESC NULLS LAST) WHERE "recipes"."hidden_at" IS NOT NULL;
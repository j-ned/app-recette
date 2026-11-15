ALTER TABLE "recipes" ADD COLUMN "group_id" text;--> statement-breakpoint
ALTER TABLE "recipes" ADD COLUMN "visibility" text DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_group_author_membership_fk" FOREIGN KEY ("group_id","owner_id") REFERENCES "public"."group_members"("group_id","user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipes_group_page_idx" ON "recipes" USING btree ("group_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST) WHERE "recipes"."group_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_visibility_check" CHECK ("recipes"."visibility" IN ('public', 'group', 'private'));--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_group_visibility_check" CHECK (("recipes"."visibility" = 'group') = ("recipes"."group_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_restricted_owner_check" CHECK ("recipes"."visibility" = 'public' OR "recipes"."owner_id" IS NOT NULL);
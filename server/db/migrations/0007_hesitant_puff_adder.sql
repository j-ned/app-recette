CREATE TABLE "recipe_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"recipe_id" text NOT NULL,
	"author_id" text NOT NULL,
	"kind" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone,
	CONSTRAINT "recipe_comments_kind_check" CHECK ("recipe_comments"."kind" IN ('avis', 'suggestion')),
	CONSTRAINT "recipe_comments_body_check" CHECK (char_length("recipe_comments"."body") BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE TABLE "recipe_votes" (
	"user_id" text NOT NULL,
	"recipe_id" text NOT NULL,
	"value" smallint NOT NULL,
	CONSTRAINT "recipe_votes_user_id_recipe_id_pk" PRIMARY KEY("user_id","recipe_id"),
	CONSTRAINT "recipe_votes_value_check" CHECK ("recipe_votes"."value" IN (-1, 1))
);
--> statement-breakpoint
ALTER TABLE "recipe_comments" ADD CONSTRAINT "recipe_comments_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_comments" ADD CONSTRAINT "recipe_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_votes" ADD CONSTRAINT "recipe_votes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipe_votes" ADD CONSTRAINT "recipe_votes_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "recipe_comments_page_idx" ON "recipe_comments" USING btree ("recipe_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "recipe_comments_author_id_idx" ON "recipe_comments" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "recipe_votes_recipe_id_idx" ON "recipe_votes" USING btree ("recipe_id");
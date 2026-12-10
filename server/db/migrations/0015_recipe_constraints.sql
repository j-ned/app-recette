ALTER TABLE "rate_limits" ADD CONSTRAINT "rate_limits_count_check" CHECK ("rate_limits"."count" >= 1);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_category_check" CHECK ("recipes"."category" IN ('Tendances', 'Express (<20m)', 'Classiques & Terroir', 'Saveurs du Monde', 'Desserts & Douceurs', 'Végétarien'));--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_difficulty_check" CHECK ("recipes"."difficulty" IN ('Facile', 'Moyen', 'Difficile'));--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_times_check" CHECK ("recipes"."prep_time_minutes" >= 0 AND "recipes"."cook_time_minutes" >= 0);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_servings_check" CHECK ("recipes"."servings" > 0);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_calories_check" CHECK ("recipes"."calories_per_serving" > 0);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_title_check" CHECK (char_length("recipes"."title") <= 120);--> statement-breakpoint
ALTER TABLE "recipes" ADD CONSTRAINT "recipes_lists_check" CHECK (jsonb_typeof("recipes"."tags") = 'array' AND jsonb_typeof("recipes"."ingredients") = 'array' AND jsonb_typeof("recipes"."steps") = 'array');
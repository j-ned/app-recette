CREATE TABLE "uploads" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"purpose" text NOT NULL,
	"content_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attached_at" timestamp with time zone,
	CONSTRAINT "uploads_purpose_check" CHECK ("uploads"."purpose" IN ('recipe', 'avatar')),
	CONSTRAINT "uploads_content_type_check" CHECK ("uploads"."content_type" IN ('image/webp', 'image/jpeg')),
	CONSTRAINT "uploads_byte_size_check" CHECK ("uploads"."byte_size" > 0),
	CONSTRAINT "uploads_status_check" CHECK ("uploads"."status" IN ('pending', 'attached'))
);
--> statement-breakpoint
ALTER TABLE "uploads" ADD CONSTRAINT "uploads_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "uploads_owner_id_idx" ON "uploads" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "uploads_pending_expires_at_idx" ON "uploads" USING btree ("expires_at") WHERE "uploads"."status" = 'pending';
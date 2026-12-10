CREATE TABLE IF NOT EXISTS "analysis_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"guest_token_hash" text,
	"status" text NOT NULL,
	"payload" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "analysis_runs" ADD CONSTRAINT "analysis_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
	WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analysis_runs_user_id_idx" ON "analysis_runs" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analysis_runs_guest_hash_idx" ON "analysis_runs" USING btree ("guest_token_hash");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "analysis_runs_expires_at_idx" ON "analysis_runs" USING btree ("expires_at");
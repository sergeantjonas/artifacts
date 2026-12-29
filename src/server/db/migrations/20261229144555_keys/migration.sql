CREATE TABLE "key_additions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"key_id" uuid NOT NULL,
	"size" integer NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "versions" ADD COLUMN "session" text;--> statement-breakpoint
CREATE INDEX "key_additions_key_id_added_at_index" ON "key_additions" ("key_id","added_at");--> statement-breakpoint
CREATE INDEX "versions_key_id_created_at_artifact_id_number_index" ON "versions" ("key_id","created_at","artifact_id","number") WHERE "key_id" is not null;--> statement-breakpoint
ALTER TABLE "key_additions" ADD CONSTRAINT "key_additions_key_id_keys_id_fkey" FOREIGN KEY ("key_id") REFERENCES "keys"("id") ON DELETE CASCADE;
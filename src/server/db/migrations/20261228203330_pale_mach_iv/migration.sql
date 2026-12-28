CREATE TABLE "artifacts" (
	"id" uuid PRIMARY KEY,
	"title" text NOT NULL,
	"file" bytea NOT NULL,
	"size" integer NOT NULL,
	"hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "artifacts_created_at_id_index" ON "artifacts" ("created_at","id") WHERE "removed_at" is null;
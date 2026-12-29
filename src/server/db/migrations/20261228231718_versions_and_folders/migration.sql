CREATE TABLE "connections" (
	"a_id" uuid,
	"b_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connections_pkey" PRIMARY KEY("a_id","b_id"),
	CONSTRAINT "connections_order" CHECK ("a_id" < "b_id")
);
--> statement-breakpoint
CREATE TABLE "files" (
	"hash" text PRIMARY KEY,
	"bytes" bytea NOT NULL,
	"size" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "folders" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "found_links" (
	"from_id" uuid,
	"target" uuid,
	CONSTRAINT "found_links_pkey" PRIMARY KEY("from_id","target")
);
--> statement-breakpoint
CREATE TABLE "keys" (
	"id" uuid PRIMARY KEY,
	"name" text NOT NULL,
	"hash" text NOT NULL UNIQUE,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "versions" (
	"artifact_id" uuid,
	"number" integer,
	"file_hash" text NOT NULL,
	"key_id" uuid,
	"origin" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "versions_pkey" PRIMARY KEY("artifact_id","number")
);
--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "has_own_title" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "folder_id" uuid;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "claude_id" uuid;--> statement-breakpoint
ALTER TABLE "artifacts" ADD COLUMN "changed_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "artifacts_changed_at_id_index" ON "artifacts" ("changed_at","id") WHERE "removed_at" is null;--> statement-breakpoint
CREATE INDEX "artifacts_folder_id_changed_at_id_index" ON "artifacts" ("folder_id","changed_at","id") WHERE "removed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "artifacts_claude_id" ON "artifacts" ("claude_id") WHERE "removed_at" is null;--> statement-breakpoint
CREATE INDEX "connections_b_id_index" ON "connections" ("b_id");--> statement-breakpoint
CREATE UNIQUE INDEX "folders_name" ON "folders" (lower("name")) WHERE "removed_at" is null;--> statement-breakpoint
CREATE INDEX "found_links_target_index" ON "found_links" ("target");--> statement-breakpoint
CREATE INDEX "versions_file_hash_index" ON "versions" ("file_hash");--> statement-breakpoint
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_folder_id_folders_id_fkey" FOREIGN KEY ("folder_id") REFERENCES "folders"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_a_id_artifacts_id_fkey" FOREIGN KEY ("a_id") REFERENCES "artifacts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "connections" ADD CONSTRAINT "connections_b_id_artifacts_id_fkey" FOREIGN KEY ("b_id") REFERENCES "artifacts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "found_links" ADD CONSTRAINT "found_links_from_id_artifacts_id_fkey" FOREIGN KEY ("from_id") REFERENCES "artifacts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_artifact_id_artifacts_id_fkey" FOREIGN KEY ("artifact_id") REFERENCES "artifacts"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_file_hash_files_hash_fkey" FOREIGN KEY ("file_hash") REFERENCES "files"("hash");--> statement-breakpoint
ALTER TABLE "versions" ADD CONSTRAINT "versions_key_id_keys_id_fkey" FOREIGN KEY ("key_id") REFERENCES "keys"("id");--> statement-breakpoint
-- Each file that is there becomes version 1. `artifacts` is locked by now, so none is missed.
INSERT INTO "files" ("hash", "bytes", "size") SELECT "hash", "file", "size" FROM "artifacts" ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "versions" ("artifact_id", "number", "file_hash", "created_at") SELECT "id", 1, "hash", "created_at" FROM "artifacts";--> statement-breakpoint
UPDATE "artifacts" SET "changed_at" = "created_at";

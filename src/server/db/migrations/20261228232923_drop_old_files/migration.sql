-- No file goes with these columns: this stops when an artifact has something in them that its
-- newest version does not have, or has no version.
SELECT pg_advisory_xact_lock(1);--> statement-breakpoint
LOCK TABLE "artifacts" IN ACCESS EXCLUSIVE MODE;
--> statement-breakpoint
DO $$ BEGIN
	IF EXISTS (
		SELECT 1 FROM "artifacts" a
		LEFT JOIN LATERAL (
			SELECT v."file_hash" FROM "versions" v
			WHERE v."artifact_id" = a."id" ORDER BY v."number" DESC LIMIT 1
		) newest ON true
		LEFT JOIN "files" f ON f."hash" = newest."file_hash"
		WHERE f."hash" IS NULL OR a."hash" <> f."hash" OR a."file" <> f."bytes"
	) THEN
		RAISE EXCEPTION 'an artifact has no version, or a file that is only in the old columns';
	END IF;
END $$;
--> statement-breakpoint
DROP TRIGGER "empty_old_file" ON "versions";--> statement-breakpoint
DROP FUNCTION "empty_old_file";--> statement-breakpoint
ALTER TABLE "artifacts" DROP COLUMN "file";--> statement-breakpoint
ALTER TABLE "artifacts" DROP COLUMN "size";--> statement-breakpoint
ALTER TABLE "artifacts" DROP COLUMN "hash";
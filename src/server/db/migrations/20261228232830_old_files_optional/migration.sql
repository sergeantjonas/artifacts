-- The same turn as `takeTurn()`, so no file that comes in now takes the number of one below.
SELECT pg_advisory_xact_lock(1);
--> statement-breakpoint
-- The app no longer names these three columns, and a later migration drops them.
ALTER TABLE "artifacts" ALTER COLUMN "file" DROP NOT NULL, ALTER COLUMN "size" DROP NOT NULL, ALTER COLUMN "hash" DROP NOT NULL;
--> statement-breakpoint
-- A file that only they have becomes a version. The app from before it had versions can
-- have written one, and `artifacts` is locked by now.
WITH "late" AS MATERIALIZED (
	SELECT a."id", a."hash", coalesce(newest."number", 0) + 1 AS "number"
	FROM "artifacts" a
	LEFT JOIN LATERAL (
		SELECT v."number", v."file_hash" FROM "versions" v
		WHERE v."artifact_id" = a."id" ORDER BY v."number" DESC LIMIT 1
	) newest ON true
	WHERE a."hash" IS NOT NULL AND a."hash" IS DISTINCT FROM newest."file_hash"
), "contents" AS (
	INSERT INTO "files" ("hash", "bytes", "size")
	SELECT DISTINCT ON (a."hash") a."hash", a."file", a."size" FROM "artifacts" a JOIN "late" USING ("id")
	ON CONFLICT DO NOTHING
), "added" AS (
	INSERT INTO "versions" ("artifact_id", "number", "file_hash") SELECT "id", "number", "hash" FROM "late"
)
UPDATE "artifacts" SET "changed_at" = now() FROM "late" WHERE "artifacts"."id" = "late"."id";
--> statement-breakpoint
-- What stays in them is the newest file or nothing. Otherwise the app that still looks at
-- them would take an old file for a new one, after going back to it. Here and not in the
-- app, which then also works once the columns are gone.
CREATE FUNCTION "empty_old_file"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	UPDATE "artifacts" SET "file" = NULL, "size" = NULL, "hash" = NULL WHERE "id" = NEW."artifact_id" AND "hash" IS NOT NULL;
	RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER "empty_old_file" AFTER INSERT ON "versions" FOR EACH ROW EXECUTE FUNCTION "empty_old_file"();

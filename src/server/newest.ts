import type { Database } from '@vyoh/server/database';
import { and, desc, eq, gt, notExists, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import * as schema from './db/schema.ts';

const { artifacts, versions } = schema;

/** The version that shows, to join to `artifacts` with `innerJoinLateral`. */
export const newestOf = (db: Pick<Database<typeof schema>, 'select'>) =>
  db
    .select({ number: versions.number, hash: versions.fileHash })
    .from(versions)
    .where(eq(versions.artifactId, artifacts.id))
    .orderBy(desc(versions.number))
    .limit(1)
    .as('newest');

/** The versions that show and have this file, also those of removed artifacts. */
export function showing(db: Pick<Database<typeof schema>, 'select'>, hash: SQLWrapper | string) {
  const [shown, later] = [alias(versions, 'shown'), alias(versions, 'later')];
  const isLater = and(eq(later.artifactId, shown.artifactId), gt(later.number, shown.number));
  return db
    .select({ artifactId: shown.artifactId })
    .from(shown)
    .where(
      and(
        eq(shown.fileHash, hash),
        notExists(db.select({ number: later.number }).from(later).where(isLater)),
      ),
    );
}

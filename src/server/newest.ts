import type { Database } from '@vyoh/server/database';
import { desc, eq } from 'drizzle-orm';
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

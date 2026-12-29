import type { Server } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { count, isNotNull, isNull, sql } from 'drizzle-orm';
import { overviewSchema } from '../contract/folders.ts';
import * as schema from './db/schema.ts';

const { artifacts, files, folders } = schema;

export const overview = (db: Database<typeof schema>) => async (app: Server) => {
  app.get('/overview', { schema: { response: { 200: overviewSchema } } }, async () => {
    const [there, counted, [all], ...removed] = await Promise.all([
      db
        .select({ id: folders.id, name: folders.name })
        .from(folders)
        .where(isNull(folders.removedAt)),
      db
        .select({ folder: artifacts.folderId, artifacts: count() })
        .from(artifacts)
        .where(isNull(artifacts.removedAt))
        .groupBy(artifacts.folderId),
      db.select({ used: sql`coalesce(sum(${files.size}), 0)`.mapWith(Number) }).from(files),
      db.$count(artifacts, isNotNull(artifacts.removedAt)),
      db.$count(folders, isNotNull(folders.removedAt)),
    ]);
    const inFolder = new Map(counted.map((one) => [one.folder, one.artifacts]));
    const total = counted.reduce((sum, one) => sum + one.artifacts, 0);
    const named = there
      .map((folder) => ({ ...folder, artifacts: inFolder.get(folder.id) ?? 0 }))
      .sort((a, b) => a.name.localeCompare(b.name, 'en'));
    return {
      folders: named,
      artifacts: total,
      // What is in a removed folder counts here too.
      inNoFolder: named.reduce((left, folder) => left - folder.artifacts, total),
      used: all?.used ?? 0,
      removed: removed[0] + removed[1],
    };
  });
};

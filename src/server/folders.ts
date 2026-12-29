import { Refusal, type Server } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { isNull } from 'drizzle-orm';
import { folderNameSchema, folderPathSchema, folderSchema } from '../contract/folders.ts';
import * as schema from './db/schema.ts';
import { refuseTaken } from './taken.ts';

const { folders } = schema;

export const foldersRoutes = (db: Database<typeof schema>) => async (app: Server) => {
  // Makes the folder, or gives one that is there another name. Harmless to send twice.
  app.put(
    '/folders/:id',
    {
      schema: { params: folderPathSchema, body: folderNameSchema, response: { 200: folderSchema } },
    },
    async ({ params: { id }, body: { name } }) => {
      const [folder] = await refuseTaken(
        db
          .insert(folders)
          .values({ id, name })
          .onConflictDoUpdate({
            target: folders.id,
            set: { name },
            setWhere: isNull(folders.removedAt),
          })
          .returning({ id: folders.id, name: folders.name }),
      );
      if (!folder) throw new Refusal(409, 'This folder was removed.');
      return folder;
    },
  );
};

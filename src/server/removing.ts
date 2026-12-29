import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, desc, eq, inArray, isNotNull, isNull, notExists, sql } from 'drizzle-orm';
import { artifactPathSchema, PER_PAGE } from '../contract/artifacts.ts';
import { folderPathSchema } from '../contract/folders.ts';
import {
  freedSchema,
  isRemovedSchema,
  removedArtifactsSchema,
  removedFoldersSchema,
  removedQuerySchema,
  removeFolderSchema,
  removeSchema,
} from '../contract/removed.ts';
import { versionPathSchema } from '../contract/versions.ts';
import * as schema from './db/schema.ts';
import { showing } from './newest.ts';
import { refuseTaken } from './taken.ts';
import { type Transaction, takeTurn } from './turn.ts';

const { artifacts, files, folders, versions } = schema;

// A second time leaves the moment of the first.
const momentOf = (
  removed: boolean,
  column: typeof artifacts.removedAt | typeof folders.removedAt,
) => (removed ? sql`coalesce(${column}, now())` : null);

export const removing = (db: Database<typeof schema>) => async (app: Server) => {
  // Not a `POST` without a body: a browser sends that to another site without asking first.
  app.put(
    '/artifacts/:id/removed',
    {
      schema: {
        params: artifactPathSchema,
        body: removeSchema,
        response: { 200: isRemovedSchema },
      },
    },
    async ({ params: { id }, body: { removed } }) => {
      const [found] = await refuseTaken(
        db
          .update(artifacts)
          .set({ removedAt: momentOf(removed, artifacts.removedAt) })
          .where(eq(artifacts.id, id))
          .returning({ id: artifacts.id }),
        'artifacts_claude_id',
        'Another artifact has its address on claude.ai by now.',
      );
      if (!found) throw new Refusal(404, 'There is no such artifact. It may be gone for good.');
      return { id, removed };
    },
  );

  // Leaves what is in it where it is, so that all of it comes back with the folder.
  app.put(
    '/folders/:id/removed',
    {
      schema: {
        params: folderPathSchema,
        body: removeFolderSchema,
        response: { 200: isRemovedSchema },
      },
    },
    async ({ params: { id }, body: { removed, name } }) => {
      const [found] = await refuseTaken(
        db
          .update(folders)
          .set({
            removedAt: momentOf(removed, folders.removedAt),
            ...(name !== undefined && { name }),
          })
          .where(eq(folders.id, id))
          .returning({ id: folders.id }),
      );
      if (!found) throw new Refusal(404, 'There is no such folder.');
      return { id, removed };
    },
  );

  app.get(
    '/removed',
    { schema: { querystring: removedQuerySchema, response: { 200: removedArtifactsSchema } } },
    async ({ query }) => {
      const { id, title, removedAt } = artifacts;
      const lastFirst = { column: removedAt, descending: true };
      const page = pageOf([lastFirst, { column: id, descending: true }], PER_PAGE, query.after);
      const itsFiles = db
        .select({ hash: versions.fileHash })
        .from(versions)
        .where(eq(versions.artifactId, id));
      const all = db
        .select({ size: sql`coalesce(sum(${files.size}), 0)`.mapWith(Number).as('size') })
        .from(files)
        .where(inArray(files.hash, itsFiles))
        .as('all');
      const { items, next } = await page.answer(
        db
          .select({ id, title, size: all.size, removedAt, cursor: page.cursor })
          .from(artifacts)
          .innerJoinLateral(all, sql`true`)
          .where(and(isNotNull(removedAt), page.where))
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      return { items: items.map(withMoment), next };
    },
  );

  // All at once: nobody has many, and they are no more than a name.
  app.get('/removed/folders', { schema: { response: { 200: removedFoldersSchema } } }, async () => {
    const rows = await db
      .select({
        id: folders.id,
        name: folders.name,
        artifacts: sql`count(${artifacts.id})`.mapWith(Number),
        removedAt: folders.removedAt,
      })
      .from(folders)
      .leftJoin(artifacts, and(eq(artifacts.folderId, folders.id), isNull(artifacts.removedAt)))
      .where(isNotNull(folders.removedAt))
      .groupBy(folders.id)
      .orderBy(desc(folders.removedAt), folders.id);
    return { items: rows.map(withMoment), next: null };
  });

  // For good, and only what was removed before. Its files go when nothing else shows them.
  app.delete(
    '/removed/:id',
    { schema: { params: artifactPathSchema, response: { 200: freedSchema } } },
    ({ params: { id } }) =>
      db.transaction(async (tx) => {
        await takeTurn(tx);
        const held = await tx
          .selectDistinct({ hash: versions.fileHash })
          .from(versions)
          .where(eq(versions.artifactId, id));
        const [gone] = await tx
          .delete(artifacts)
          .where(and(eq(artifacts.id, id), isNotNull(artifacts.removedAt)))
          .returning({ id: artifacts.id });
        if (!gone) {
          const isThere = (await tx.$count(artifacts, eq(artifacts.id, id))) > 0;
          throw isThere
            ? new Refusal(409, 'This artifact was taken back, so it stays.')
            : new Refusal(404, 'This artifact is gone already.');
        }
        return { freed: await removeUnused(tx, held) };
      }),
  );

  // For good too, with every version that has the same file, in any artifact. Otherwise it
  // would give no room. What shows stays, so an artifact always has a version.
  app.delete(
    '/artifacts/:id/versions/:number',
    { schema: { params: versionPathSchema, response: { 200: freedSchema } } },
    ({ params: { id, number } }) =>
      db.transaction(async (tx) => {
        await takeTurn(tx);
        const [found] = await tx
          .select({ hash: versions.fileHash })
          .from(versions)
          .innerJoin(artifacts, eq(artifacts.id, versions.artifactId))
          .where(
            and(eq(artifacts.id, id), eq(versions.number, number), isNull(artifacts.removedAt)),
          );
        if (!found) throw new Refusal(404, 'This version is not there any more.');
        const [shown] = await showing(tx, found.hash).limit(1);
        if (shown)
          throw new Refusal(
            409,
            'An artifact shows this page now, or one that was removed, so it stays.',
          );
        await tx.delete(versions).where(eq(versions.fileHash, found.hash));
        return { freed: await removeUnused(tx, [found]) };
      }),
  );
};

/** Removes the files among these that no version has any more, and answers how large they were. */
async function removeUnused(tx: Transaction, held: readonly { hash: string }[]): Promise<number> {
  const isUsed = tx
    .select({ hash: versions.fileHash })
    .from(versions)
    .where(eq(versions.fileHash, files.hash));
  const hashes = held.map(({ hash }) => hash);
  const freed = await tx
    .delete(files)
    .where(and(inArray(files.hash, hashes), notExists(isUsed)))
    .returning({ size: files.size });
  return freed.reduce((sum, { size }) => sum + size, 0);
}

/** Every row here has a moment, which the type of the column does not know. */
const withMoment = <Row extends { removedAt: Date | null }>({ removedAt, ...row }: Row) => ({
  ...row,
  removedAt: (removedAt ?? new Date(0)).toISOString(),
});

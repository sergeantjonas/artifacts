import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, desc, eq, isNotNull, lt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { PER_PAGE } from '../contract/artifacts.ts';
import {
  cameInListSchema,
  cameInQuerySchema,
  type Key,
  keyPathSchema,
  keySchema,
  keysSchema,
  newKeySchema,
} from '../contract/keys.ts';
import * as schema from './db/schema.ts';
import { isOfLastDay } from './key-limits.ts';
import { newestOf } from './newest.ts';

const { artifacts, keyAdditions, keys, versions } = schema;

type Row = Record<'createdAt', Date> &
  Record<'lastUsedAt' | 'endedAt', Date | null> &
  Pick<Key, 'id' | 'name' | 'added'>;

const answer = (row: Row): Key => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  endedAt: row.endedAt?.toISOString() ?? null,
});

/** For the owner: makes and ends keys, and shows what came in with each. */
export const keysRoutes = (db: Database<typeof schema>) => async (app: Server) => {
  // Never the hash: nothing outside the server needs it.
  const select = () => {
    const last = db
      .select({
        added: sql`coalesce(sum(${keyAdditions.size}), 0)`.mapWith(Number).as('added'),
      })
      .from(keyAdditions)
      .where(and(eq(keyAdditions.keyId, keys.id), isOfLastDay))
      .as('last');
    return db
      .select({
        id: keys.id,
        name: keys.name,
        createdAt: keys.createdAt,
        lastUsedAt: keys.lastUsedAt,
        endedAt: keys.endedAt,
        added: last.added,
      })
      .from(keys)
      .innerJoinLateral(last, sql`true`);
  };
  const one = async (id: string): Promise<Key> => {
    const [row] = await select().where(eq(keys.id, id));
    if (!row) throw new Refusal(404, 'There is no such key.');
    return answer(row);
  };

  // All at once: there is one for each place that adds.
  app.get('/keys', { schema: { response: { 200: keysSchema } } }, async () => {
    const rows = await select().orderBy(desc(keys.createdAt), keys.id);
    return { items: rows.map(answer), next: null };
  });

  // Only takes the hash, so the key itself is in no log and no answer. Harmless to send twice.
  app.put(
    '/keys/:id',
    { schema: { params: keyPathSchema, body: newKeySchema, response: { 200: keySchema } } },
    async ({ params: { id }, body: { name, hash } }) => {
      await db.insert(keys).values({ id, name, hash }).onConflictDoNothing();
      const [same] = await db
        .select({ id: keys.id })
        .from(keys)
        .where(and(eq(keys.id, id), eq(keys.hash, hash)));
      if (!same) throw new Refusal(409, 'This key is there already, or its id is. Make a new one.');
      return one(id);
    },
  );

  // Nothing brings it back: whoever needs one again gets a new one.
  app.put(
    '/keys/:id/ended',
    { schema: { params: keyPathSchema, response: { 200: keySchema } } },
    async ({ params: { id } }) => {
      await db
        .update(keys)
        .set({ endedAt: sql`coalesce(${keys.endedAt}, now())` })
        .where(eq(keys.id, id));
      return one(id);
    },
  );

  app.get(
    '/keys/:id/versions',
    {
      schema: {
        params: keyPathSchema,
        querystring: cameInQuerySchema,
        response: { 200: cameInListSchema },
      },
    },
    async ({ params: { id }, query }) => {
      const { number, note, origin, session, createdAt } = versions;
      // In the order of the index in `schema.ts`.
      const page = pageOf(
        [
          { column: createdAt, descending: true },
          { column: versions.artifactId, descending: true },
          { column: number, descending: true },
        ],
        PER_PAGE,
        query.after,
      );
      const newest = newestOf(db);
      const earlier = alias(versions, 'earlier');
      const before = db
        .select({ number: sql`max(${earlier.number})`.mapWith(Number).as('before') })
        .from(earlier)
        .where(and(eq(earlier.artifactId, versions.artifactId), lt(earlier.number, number)))
        .as('before');
      const { items, next } = await page.answer(
        db
          .select({
            artifact: {
              id: artifacts.id,
              title: artifacts.title,
              isRemoved: sql<boolean>`${isNotNull(artifacts.removedAt)}`,
            },
            number,
            note,
            origin,
            session,
            createdAt,
            newest: newest.number,
            shows: sql<boolean>`${eq(newest.hash, versions.fileHash)}`,
            before: before.number,
            cursor: page.cursor,
          })
          .from(versions)
          .innerJoin(artifacts, eq(artifacts.id, versions.artifactId))
          .innerJoinLateral(newest, sql`true`)
          .innerJoinLateral(before, sql`true`)
          .where(and(eq(versions.keyId, id), page.where))
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      if (items.length === 0 && !query.after) await one(id);
      return {
        items: items.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
        next,
      };
    },
  );
};

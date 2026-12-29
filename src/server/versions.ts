import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, count, eq, exists, isNull, ne, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { artifactPathSchema, PER_PAGE } from '../contract/artifacts.ts';
import {
  type Version,
  versionPathSchema,
  versionSchema,
  versionsQuerySchema,
  versionsSchema,
} from '../contract/versions.ts';
import * as schema from './db/schema.ts';
import { showing } from './newest.ts';

const { artifacts, files, keys, versions } = schema;
const { number, note, origin, createdAt } = versions;

/** For a join, so that a removed artifact has no versions to look at. */
const itsArtifact = and(eq(artifacts.id, versions.artifactId), isNull(artifacts.removedAt));

const other = alias(versions, 'other');
const isAlike = eq(other.fileHash, versions.fileHash);

const columnsOf = (db: Database<typeof schema>) => {
  // Not `$count`, which leaves out the other name of a table.
  const countOf = (which: SQL | undefined) =>
    sql`(${db.select({ count: count() }).from(other).where(which)})`.mapWith(Number);
  const isHere = eq(other.artifactId, versions.artifactId);
  return {
    number,
    size: files.size,
    note,
    key: keys.name,
    origin,
    createdAt,
    alikeHere: countOf(and(isAlike, isHere, ne(other.number, number))),
    alikeElsewhere: countOf(and(isAlike, ne(other.artifactId, versions.artifactId))),
    stays: sql<boolean>`${exists(showing(db, versions.fileHash))}`,
  };
};

const answer = (row: Omit<Version, 'createdAt'> & { createdAt: Date }): Version => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});

export const versionsRoutes = (db: Database<typeof schema>) => async (app: Server) => {
  app.get(
    '/artifacts/:id/versions',
    {
      schema: {
        params: artifactPathSchema,
        querystring: versionsQuerySchema,
        response: { 200: versionsSchema },
      },
    },
    async ({ params: { id }, query }) => {
      // The primary key is an index in this order.
      const page = pageOf([{ column: number, descending: true }], PER_PAGE, query.after);
      const { items, next } = await page.answer(
        db
          .select({ ...columnsOf(db), cursor: page.cursor })
          .from(versions)
          .innerJoin(artifacts, itsArtifact)
          .innerJoin(files, eq(files.hash, versions.fileHash))
          .leftJoin(keys, eq(keys.id, versions.keyId))
          .where(and(eq(versions.artifactId, id), page.where))
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      // An artifact always has a version.
      if (items.length === 0 && !query.after) throw new Refusal(404, 'There is no such artifact.');
      return { items: items.map(answer), next };
    },
  );

  app.get(
    '/artifacts/:id/versions/:number',
    { schema: { params: versionPathSchema, response: { 200: versionSchema } } },
    async ({ params }) => {
      const [row] = await db
        .select(columnsOf(db))
        .from(versions)
        .innerJoin(artifacts, itsArtifact)
        .innerJoin(files, eq(files.hash, versions.fileHash))
        .leftJoin(keys, eq(keys.id, versions.keyId))
        .where(and(eq(versions.artifactId, params.id), eq(number, params.number)));
      if (!row) throw new Refusal(404, 'There is no such version.');
      return answer(row);
    },
  );
};

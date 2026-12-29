import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, eq, isNull } from 'drizzle-orm';
import { artifactPathSchema, PER_PAGE } from '../contract/artifacts.ts';
import {
  type Version,
  versionPathSchema,
  versionSchema,
  versionsQuerySchema,
  versionsSchema,
} from '../contract/versions.ts';
import * as schema from './db/schema.ts';

const { artifacts, files, versions } = schema;
const { number, note, createdAt } = versions;

/** For a join, so that a removed artifact has no versions to look at. */
const itsArtifact = and(eq(artifacts.id, versions.artifactId), isNull(artifacts.removedAt));

const columns = { number, size: files.size, note, createdAt };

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
          .select({ ...columns, cursor: page.cursor })
          .from(versions)
          .innerJoin(artifacts, itsArtifact)
          .innerJoin(files, eq(files.hash, versions.fileHash))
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
        .select(columns)
        .from(versions)
        .innerJoin(artifacts, itsArtifact)
        .innerJoin(files, eq(files.hash, versions.fileHash))
        .where(and(eq(versions.artifactId, params.id), eq(number, params.number)));
      if (!row) throw new Refusal(404, 'There is no such version.');
      return answer(row);
    },
  );
};

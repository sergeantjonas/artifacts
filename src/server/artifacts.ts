import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  type Artifact,
  artifactPathSchema,
  artifactSchema,
  artifactsQuerySchema,
  artifactsSchema,
  MOST_BYTES,
} from '../contract/artifacts.ts';
import * as schema from './db/schema.ts';
import { keep } from './keep.ts';
import { newestOf } from './newest.ts';
import { refuseOther } from './page/check.ts';

const table = schema.artifacts;
const { id, createdAt } = table;
const { size, hash } = schema.files;
const columns = { id, title: table.title, size, createdAt };
const isThere = isNull(table.removedAt);

const answer = (row: Omit<Artifact, 'createdAt'> & { createdAt: Date }): Artifact => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
});

export const artifacts = (db: Database<typeof schema>) => async (app: Server) => {
  // The file is the body itself. Kept to this plugin, so no other route takes HTML.
  app.addContentTypeParser('text/html', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );

  app.get(
    '/artifacts',
    { schema: { querystring: artifactsQuerySchema, response: { 200: artifactsSchema } } },
    async ({ query }) => {
      // In the order of the index in `schema.ts`.
      const newestFirst = { column: createdAt, descending: true };
      const page = pageOf([newestFirst, { column: id, descending: true }], 50, query.after);
      const newest = newestOf(db);
      const { items, next } = await page.answer(
        db
          .select({ ...columns, cursor: page.cursor })
          .from(table)
          .innerJoinLateral(newest, sql`true`)
          .innerJoin(schema.files, eq(hash, newest.hash))
          .where(and(isThere, page.where))
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      return { items: items.map(answer), next };
    },
  );

  const one = async (which: string): Promise<Artifact> => {
    const newest = newestOf(db);
    const [row] = await db
      .select(columns)
      .from(table)
      .innerJoinLateral(newest, sql`true`)
      .innerJoin(schema.files, eq(hash, newest.hash))
      .where(and(eq(id, which), isThere));
    if (!row) throw new Refusal(404, 'There is no such artifact.');
    return answer(row);
  };

  app.get(
    '/artifacts/:id',
    { schema: { params: artifactPathSchema, response: { 200: artifactSchema } } },
    ({ params }) => one(params.id),
  );

  // Makes the artifact, or gives one that is there a new version. The older ones stay.
  app.put(
    '/artifacts/:id/file',
    {
      bodyLimit: MOST_BYTES,
      schema: { params: artifactPathSchema, response: { 200: artifactSchema } },
    },
    async ({ params, body }) => {
      if (!Buffer.isBuffer(body)) throw new Refusal(415, 'Send the page itself, as text/html.');
      refuseOther(body);
      await keep(db, params.id, body);
      return one(params.id);
    },
  );
};

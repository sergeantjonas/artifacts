import { createHash } from 'node:crypto';
import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, eq, isNull } from 'drizzle-orm';
import {
  type Artifact,
  artifactPathSchema,
  artifactSchema,
  artifactsQuerySchema,
  artifactsSchema,
  MOST_BYTES,
} from '../contract/artifacts.ts';
import * as schema from './db/schema.ts';
import { titleOf } from './page/title.ts';

const table = schema.artifacts;
const { id, createdAt } = table;
const columns = { id, title: table.title, size: table.size, createdAt };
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
      const { items, next } = await page.answer(
        db
          .select({ ...columns, cursor: page.cursor })
          .from(table)
          .where(and(isThere, page.where))
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      return { items: items.map(answer), next };
    },
  );

  app.get(
    '/artifacts/:id',
    { schema: { params: artifactPathSchema, response: { 200: artifactSchema } } },
    async ({ params }) => {
      const [row] = await db
        .select(columns)
        .from(table)
        .where(and(eq(id, params.id), isThere));
      if (!row) throw new Refusal(404, 'There is no such artifact.');
      return answer(row);
    },
  );

  // Makes the artifact, or gives one that is there another file and the title in it.
  app.put(
    '/artifacts/:id/file',
    {
      bodyLimit: MOST_BYTES,
      schema: { params: artifactPathSchema, response: { 200: artifactSchema } },
    },
    async ({ params, body }) => {
      if (!Buffer.isBuffer(body)) throw new Refusal(415, 'Send the page itself, as text/html.');
      if (body.length === 0) throw new Refusal(400, 'This file is empty.');
      const file = {
        file: body,
        title: titleOf(body),
        size: body.length,
        hash: createHash('sha256').update(body).digest('hex'),
      };
      const [row] = await db
        .insert(table)
        .values({ id: params.id, ...file })
        .onConflictDoUpdate({ target: id, set: file, setWhere: isThere })
        .returning(columns);
      if (!row) throw new Refusal(409, 'This artifact was removed.');
      return answer(row);
    },
  );
};

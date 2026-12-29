import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, eq, ilike, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  type Artifact,
  artifactPathSchema,
  artifactSchema,
  artifactsQuerySchema,
  artifactsSchema,
  changeSchema,
  fileHeadersSchema,
  MOST_BYTES,
  NO_FOLDER,
  PER_PAGE,
} from '../contract/artifacts.ts';
import { titleSchema } from '../contract/page.ts';
import { showSchema } from '../contract/versions.ts';
import * as schema from './db/schema.ts';
import { goBack, keep, refuseGone } from './keep.ts';
import { newestOf } from './newest.ts';
import { refuseOther } from './page/check.ts';

const table = schema.artifacts;
const { id, createdAt, changedAt } = table;
const { size, hash } = schema.files;
const { folders } = schema;
const isThere = isNull(table.removedAt);
/** For a join, so that what is in a removed folder is in none. */
export const itsFolder = and(eq(folders.id, table.folderId), isNull(folders.removedAt));

const columnsOf = (db: Database<typeof schema>, newest: ReturnType<typeof newestOf>) => ({
  id,
  title: table.title,
  size,
  version: newest.number,
  versions: db.$count(schema.versions, eq(schema.versions.artifactId, id)),
  folder: { id: folders.id, name: folders.name },
  createdAt,
  changedAt,
});

type Row = Omit<Artifact, 'createdAt' | 'changedAt'> & { createdAt: Date; changedAt: Date };

const answer = (row: Row): Artifact => ({
  ...row,
  createdAt: row.createdAt.toISOString(),
  changedAt: row.changedAt.toISOString(),
});

function inFolder(which: string | undefined) {
  if (which === undefined) return undefined;
  if (which === NO_FOLDER) return isNull(folders.id);
  return and(eq(table.folderId, which), isNotNull(folders.id));
}

/** What someone typed is looked for as it is, also a `%`. */
export const withWords = (q: string | undefined) =>
  q ? ilike(table.title, `%${q.replace(/[\\%_]/g, '\\$&')}%`) : undefined;

const withTitle = (title: string | undefined) =>
  title === undefined ? undefined : sql`lower(${table.title}) = lower(${title})`;

/** A header holds no `é`, so it comes encoded. */
function readTitle(sent: string | undefined): string | undefined {
  if (sent === undefined) return undefined;
  const refuse = (message: string) =>
    new Refusal(400, message, [{ in: 'body', path: ['title'], message }]);
  let text: string;
  try {
    text = decodeURIComponent(sent);
  } catch {
    throw refuse('Write the title as in an address: %20 for a space, and %25 for a %.');
  }
  const read = titleSchema.safeParse(text);
  if (read.success) return read.data;
  throw refuse(read.error.issues[0]?.message ?? 'Give it another title.');
}

export const artifacts = (db: Database<typeof schema>) => async (app: Server) => {
  // The file is the body itself. Kept to this plugin, so no other route takes HTML.
  app.addContentTypeParser('text/html', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );

  app.get(
    '/artifacts',
    { schema: { querystring: artifactsQuerySchema, response: { 200: artifactsSchema } } },
    async ({ query }) => {
      // In the order of the indexes in `schema.ts`.
      const newestFirst = { column: changedAt, descending: true };
      const page = pageOf([newestFirst, { column: id, descending: true }], PER_PAGE, query.after);
      const newest = newestOf(db);
      const { items, next } = await page.answer(
        db
          .select({ ...columnsOf(db, newest), cursor: page.cursor })
          .from(table)
          .innerJoinLateral(newest, sql`true`)
          .innerJoin(schema.files, eq(hash, newest.hash))
          .leftJoin(folders, itsFolder)
          .where(
            and(
              isThere,
              inFolder(query.folder),
              withWords(query.q),
              withTitle(query.title),
              page.where,
            ),
          )
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      return { items: items.map(answer), next };
    },
  );

  const one = async (which: string): Promise<Artifact> => {
    const newest = newestOf(db);
    const [row] = await db
      .select(columnsOf(db, newest))
      .from(table)
      .innerJoinLateral(newest, sql`true`)
      .innerJoin(schema.files, eq(hash, newest.hash))
      .leftJoin(folders, itsFolder)
      .where(and(eq(id, which), isThere));
    if (!row) throw new Refusal(404, 'There is no such artifact.');
    return answer(row);
  };

  app.get(
    '/artifacts/:id',
    { schema: { params: artifactPathSchema, response: { 200: artifactSchema } } },
    ({ params }) => one(params.id),
  );

  app.patch(
    '/artifacts/:id',
    {
      schema: { params: artifactPathSchema, body: changeSchema, response: { 200: artifactSchema } },
    },
    async ({ params, body: { title, folder } }) => {
      const change = {
        ...(title !== undefined && { title, hasOwnTitle: true }),
        ...(folder !== undefined && { folderId: folder === NO_FOLDER ? null : folder }),
      };
      if (Object.keys(change).length > 0) {
        await db.transaction(async (tx) => {
          if (change.folderId) await refuseGone(tx, change.folderId);
          await tx
            .update(table)
            .set(change)
            .where(and(eq(id, params.id), isThere));
        });
      }
      return one(params.id);
    },
  );

  // Shows an older version again, as one more version. Twice gives one.
  app.put(
    '/artifacts/:id/shown',
    { schema: { params: artifactPathSchema, body: showSchema, response: { 200: artifactSchema } } },
    async ({ params, body }) => {
      await goBack(db, params.id, body);
      return one(params.id);
    },
  );

  // Makes the artifact, or gives one that is there a new version. The older ones stay.
  app.put(
    '/artifacts/:id/file',
    {
      bodyLimit: MOST_BYTES,
      schema: {
        params: artifactPathSchema,
        headers: fileHeadersSchema,
        response: { 200: artifactSchema },
      },
    },
    async ({ params, body, headers }) => {
      if (!Buffer.isBuffer(body)) throw new Refusal(415, 'Send the page itself, as text/html.');
      refuseOther(body);
      const folder = headers['artifact-folder'];
      await keep(db, params.id, body, {
        title: readTitle(headers['artifact-title']),
        folderId: folder === NO_FOLDER ? null : folder,
      });
      return one(params.id);
    },
  );
};

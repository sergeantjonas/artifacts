import { createHash } from 'node:crypto';
import { Refusal, type Server } from '@vyoh/server';
import { type Database, pageOf } from '@vyoh/server/database';
import { and, asc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import type * as z from 'zod/mini';
import { artifactPathSchema, MOST_BYTES, PER_PAGE } from '../contract/artifacts.ts';
import {
  foundQuerySchema,
  foundSchema,
  KEY_START,
  nameSchema,
  noteSchema,
  storedSchema,
  storeHeadersSchema,
} from '../contract/keys.ts';
import { secretsIn } from '../contract/secrets.ts';
import { itsFolder, withWords } from './artifacts.ts';
import * as schema from './db/schema.ts';
import { keep } from './keep.ts';
import { noKey } from './key-limits.ts';
import { newestOf } from './newest.ts';
import { refuseOther } from './page/check.ts';

const { artifacts, files, folders, keys } = schema;

declare module 'fastify' {
  interface FastifyRequest {
    /** Of the key that a request under `/api/with-key/` came with. */
    keyId: string;
  }
}

const KEY = new RegExp(`^Bearer (${KEY_START}[\\w-]{43})$`);

const USED = {
  users: ['the command `artifact`'] as [string],
  expect: 'when a Claude session stores, finds or reads an artifact',
  whenDown: 'the command says so, and the session tries again later',
};

/** A header holds no `é`, so it comes encoded. */
function readHeader(name: string, sent: string | undefined, read: z.ZodMiniType<string>) {
  if (sent === undefined) return undefined;
  const refuse = (message: string) =>
    new Refusal(400, `${name}: ${message}`, [{ in: 'header', path: [name], message }]);
  let text: string;
  try {
    text = decodeURIComponent(sent);
  } catch {
    throw refuse('Write it as in an address: %20 for a space, and %25 for a %.');
  }
  const found = read.safeParse(text);
  if (found.success) return found.data;
  throw refuse(found.error.issues[0]?.message ?? 'This does not fit.');
}

/**
 * For programs, at the one address that nginx opens without its password: they find, read,
 * add and replace. Nothing here removes, moves, renames or goes back, so whatever a key does
 * can be undone in the app.
 */
export const withKey = (db: Database<typeof schema>) => async (app: Server) => {
  app.addContentTypeParser('text/html', { parseAs: 'buffer' }, (_request, body, done) =>
    done(null, body),
  );

  app.decorateRequest('keyId', '');
  // Before the body is read, so that a stranger cannot make the server hold 5 MB.
  app.addHook('onRequest', async (request) => {
    const [, key] = KEY.exec(request.headers.authorization ?? '') ?? [];
    if (!key) throw noKey();
    const hash = createHash('sha256').update(key).digest('hex');
    const [found] = await db
      .select({ id: keys.id })
      .from(keys)
      .where(and(eq(keys.hash, hash), isNull(keys.endedAt)));
    if (!found) throw noKey();
    request.keyId = found.id;
    // Once a minute is enough to see whether someone still uses it. Also for a `GET`: a page of
    // another site has no key, so it cannot send one that changes this.
    const isOld = or(
      isNull(keys.lastUsedAt),
      lt(keys.lastUsedAt, sql`now() - interval '1 minute'`),
    );
    await db
      .update(keys)
      .set({ lastUsedAt: sql`now()` })
      .where(and(eq(keys.id, found.id), isOld));
  });

  app.get(
    '/artifacts',
    {
      config: { contract: USED },
      schema: { querystring: foundQuerySchema, response: { 200: foundSchema } },
    },
    async ({ query }) => {
      const { id, title, changedAt, removedAt } = artifacts;
      const newestFirst = { column: changedAt, descending: true };
      const page = pageOf([newestFirst, { column: id, descending: true }], PER_PAGE, query.after);
      const newest = newestOf(db);
      const { items, next } = await page.answer(
        db
          .select({
            id,
            title,
            folder: folders.name,
            version: newest.number,
            changedAt,
            cursor: page.cursor,
          })
          .from(artifacts)
          .innerJoinLateral(newest, sql`true`)
          .leftJoin(folders, itsFolder)
          .where(and(isNull(removedAt), withWords(query.q), page.where))
          .orderBy(...page.orderBy)
          .limit(page.limit),
      );
      return {
        items: items.map((row) => ({ ...row, changedAt: row.changedAt.toISOString() })),
        next,
      };
    },
  );

  app.get(
    '/artifacts/:id/file',
    // The contract only takes answers in JSON, so `tests/command.test.ts` guards this one.
    { schema: { params: artifactPathSchema } },
    async ({ params }, reply) => {
      const newest = newestOf(db);
      const [row] = await db
        .select({ bytes: files.bytes })
        .from(artifacts)
        .innerJoinLateral(newest, sql`true`)
        .innerJoin(files, eq(files.hash, newest.hash))
        .where(and(eq(artifacts.id, params.id), isNull(artifacts.removedAt)));
      if (!row) throw new Refusal(404, 'There is no such artifact.');
      // Nothing keeps it in a sandbox here, so no browser may show it as a page.
      return reply
        .headers({
          'content-disposition': 'attachment; filename="artifact.html"',
          'x-content-type-options': 'nosniff',
          'cache-control': 'no-store',
        })
        .type('application/octet-stream')
        .send(row.bytes);
    },
  );

  app.put(
    '/artifacts/:id/file',
    {
      bodyLimit: MOST_BYTES,
      config: { contract: USED },
      schema: {
        params: artifactPathSchema,
        headers: storeHeadersSchema,
        response: { 200: storedSchema },
      },
    },
    async ({ params: { id }, body, headers, keyId }) => {
      if (!Buffer.isBuffer(body)) throw new Refusal(415, 'Send the page itself, as text/html.');
      refuseOther(body);
      const secrets = secretsIn(body);
      if (secrets.length > 0) {
        throw new Refusal(422, `Not kept, because it seems to hold ${secrets.join(', and ')}.`);
      }
      const by = {
        keyId,
        origin: readHeader('artifact-origin', headers['artifact-origin'], nameSchema),
        session: readHeader('artifact-session', headers['artifact-session'], nameSchema),
        note: readHeader('artifact-note', headers['artifact-note'], noteSchema),
      };
      const folder = readHeader('artifact-folder', headers['artifact-folder'], nameSchema);
      const folderId = folder === undefined ? undefined : await folderCalled(folder);
      const { number, isNew } = await keep(db, id, body, { title: undefined, folderId, by });
      const [after] = await db
        .select({ title: artifacts.title })
        .from(artifacts)
        .where(eq(artifacts.id, id));
      return { id, title: after?.title ?? '', version: number, isNew };
    },
  );

  async function folderCalled(name: string): Promise<string> {
    const there = await db
      .select({ id: folders.id, name: folders.name })
      .from(folders)
      .where(isNull(folders.removedAt))
      .orderBy(asc(folders.name));
    const found = there.find((one) => one.name.toLowerCase() === name.toLowerCase());
    if (found) return found.id;
    const names = there.map((one) => `“${one.name}”`).join(', ');
    throw new Refusal(
      404,
      `There is no folder “${name}”, and a key makes none. ${names ? `There are: ${names}.` : 'There are none yet.'}`,
    );
  }
};

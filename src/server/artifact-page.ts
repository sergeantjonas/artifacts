import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Refusal, type Server } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { artifactPathSchema } from '../contract/artifacts.ts';
import * as schema from './db/schema.ts';
import { newestOf } from './newest.ts';
import { STAND_IN, withStandIn } from './page/in-front.ts';
import { ARTIFACT_POLICY } from './policy.ts';

const compress = promisify(zlib.brotliCompress);
// Packed at each visit, and 4 is where more time saves little.
const FAST = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } };
// What a browser keeps is old when one of these changes, and not only the file.
const VERSION = createHash('sha256')
  .update(STAND_IN)
  .update(ARTIFACT_POLICY)
  .digest('hex')
  .slice(0, 8);

const { artifacts, files } = schema;

/** Gives out an artifact as the page that it is, to a frame of the app and to nobody else. */
export const artifactPage = (db: Database<typeof schema>) => async (app: Server) => {
  app.get(
    '/artifacts/:id/page',
    { schema: { params: artifactPathSchema } },
    async ({ params, headers }, reply) => {
      reply.header('vary', 'Sec-Fetch-Dest, Accept-Encoding');
      // Opened by itself, nothing would keep an artifact from going to another address.
      // Before anything else, so that such a visit never hears "not changed". A browser
      // leaves this header out without HTTPS, and the page is in its sandbox then too.
      const goesTo = headers['sec-fetch-dest'];
      if (goesTo !== undefined && goesTo !== 'iframe') {
        return reply.header('cache-control', 'no-store').redirect(`/a/${params.id}`);
      }

      const newest = newestOf(db);
      const [found] = await db
        .select({ hash: newest.hash })
        .from(artifacts)
        .innerJoinLateral(newest, sql`true`)
        .where(and(eq(artifacts.id, params.id), isNull(artifacts.removedAt)));
      if (!found) throw new Refusal(404, 'There is no such artifact.');

      const isPacked = /\bbr\b(?!\s*;\s*q=0(?:\.0*)?\s*(?:,|$))/.test(
        headers['accept-encoding'] ?? '',
      );
      const tag = `"${found.hash}-${VERSION}${isPacked ? '-br' : ''}"`;
      reply.headers({
        'content-security-policy': ARTIFACT_POLICY,
        'x-content-type-options': 'nosniff',
        'cache-control': 'private, no-cache',
        etag: tag,
      });
      if (hasTag(headers['if-none-match'], tag)) return reply.code(304).send();

      const [row] = await db
        .select({ bytes: files.bytes })
        .from(files)
        .where(eq(files.hash, found.hash));
      if (!row) throw new Refusal(404, 'There is no such artifact.');
      const page = withStandIn(row.bytes);
      reply.type('text/html; charset=utf-8');
      if (!isPacked) return reply.send(page);
      const packed = await compress(page, FAST);
      return reply.header('content-encoding', 'br').send(packed);
    },
  );
};

/** nginx makes a tag weak when it packs an answer itself. */
function hasTag(sent: string | undefined, tag: string): boolean {
  return (sent ?? '').split(',').some((one) => one.trim().replace(/^W\//, '') === tag);
}

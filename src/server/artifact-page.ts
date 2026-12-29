import { createHash, createHmac, randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { Refusal, type Server } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { and, eq, isNull, sql } from 'drizzle-orm';
import type { FastifyReply } from 'fastify';
import { artifactPathSchema } from '../contract/artifacts.ts';
import { versionPathSchema } from '../contract/versions.ts';
import * as schema from './db/schema.ts';
import { newestOf } from './newest.ts';
import { STAND_IN, withStandIn } from './page/in-front.ts';
import { ARTIFACT_POLICY } from './policy.ts';

const compress = promisify(zlib.brotliCompress);
// Packed at each visit, and 4 is where more time saves little.
const FAST = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } };
// A new one at each start, so nobody has to keep it. An artifact that is open meanwhile and
// loads itself again then starts empty, until the page of the app is loaded again too.
const SECRET = randomBytes(32);
// What a browser keeps is old when one of these changes, and not only the file.
const AROUND = createHash('sha256').update(STAND_IN).update(ARTIFACT_POLICY).digest();

const { artifacts, files, versions } = schema;

/**
 * Gives out an artifact as the page that it is, to a frame of the app and to nobody else. An
 * older version goes out in the same way, because it is the same kind of code.
 */
export const artifactPage = (db: Database<typeof schema>) => async (app: Server) => {
  app.get(
    '/artifacts/:id/page',
    { schema: { params: artifactPathSchema } },
    async ({ params, headers }, reply) => {
      if (!isForFrame(headers, reply)) return reply.redirect(`/a/${params.id}`);
      const newest = newestOf(db);
      const [found] = await db
        .select({ hash: newest.hash })
        .from(artifacts)
        .innerJoinLateral(newest, sql`true`)
        .where(and(eq(artifacts.id, params.id), isNull(artifacts.removedAt)));
      if (!found) throw new Refusal(404, 'There is no such artifact.');
      return give(params.id, found.hash, headers, reply);
    },
  );

  app.get(
    '/artifacts/:id/versions/:number/page',
    { schema: { params: versionPathSchema } },
    async ({ params: { id, number }, headers }, reply) => {
      if (!isForFrame(headers, reply)) return reply.redirect(`/a/${id}?version=${number}`);
      const [found] = await db
        .select({ hash: versions.fileHash })
        .from(versions)
        .innerJoin(artifacts, eq(artifacts.id, versions.artifactId))
        .where(and(eq(artifacts.id, id), eq(versions.number, number), isNull(artifacts.removedAt)));
      if (!found) throw new Refusal(404, 'There is no such version.');
      return give(id, found.hash, headers, reply);
    },
  );

  async function give(id: string, hash: string, headers: IncomingHttpHeaders, reply: FastifyReply) {
    const isPacked = /\bbr\b(?!\s*;\s*q=0(?:\.0*)?\s*(?:,|$))/.test(
      String(headers['accept-encoding'] ?? ''),
    );
    const of = {
      mark: createHmac('sha256', SECRET).update(id.toLowerCase()).digest('hex'),
      isFromApp: isFromApp(headers, id),
    };
    const around = createHash('sha256').update(AROUND).update(of.mark).update(`${of.isFromApp}`);
    const tag = `"${hash}-${around.digest('hex').slice(0, 16)}${isPacked ? '-br' : ''}"`;
    reply.headers({
      'content-security-policy': ARTIFACT_POLICY,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-cache',
      etag: tag,
    });
    if (hasTag(headers['if-none-match'], tag)) return reply.code(304).send();

    const [row] = await db.select({ bytes: files.bytes }).from(files).where(eq(files.hash, hash));
    if (!row) throw new Refusal(404, 'There is no such artifact.');
    const page = withStandIn(row.bytes, of);
    reply.type('text/html; charset=utf-8');
    if (!isPacked) return reply.send(page);
    const packed = await compress(page, FAST);
    return reply.header('content-encoding', 'br').send(packed);
  }
};

/**
 * Opened by itself, nothing would keep an artifact from going to another address. Asked
 * before anything else, so that such a visit never hears "not changed". A browser leaves
 * this header out without HTTPS, and the page is in its sandbox then too.
 */
function isForFrame(headers: IncomingHttpHeaders, reply: FastifyReply): boolean {
  reply.header('vary', 'Sec-Fetch-Dest, Sec-Fetch-Site, Accept-Encoding');
  const goesTo = headers['sec-fetch-dest'];
  const isForFrame = goesTo === undefined || goesTo === 'iframe';
  if (!isForFrame) reply.header('cache-control', 'no-store');
  return isForFrame;
}

/**
 * Whether the page of this artifact in the app fills the frame. An artifact counts as another
 * site, also to itself. But in Firefox it can take the address of another one and load that
 * again, as the site that filled the frame first. The page around it is then not the right one.
 */
function isFromApp(headers: IncomingHttpHeaders, id: string): boolean {
  const around = URL.parse(headers.referer ?? '')?.pathname.toLowerCase();
  return headers['sec-fetch-site'] === 'same-origin' && around === `/a/${id.toLowerCase()}`;
}

/** nginx makes a tag weak when it packs an answer itself. */
function hasTag(sent: string | undefined, tag: string): boolean {
  return (sent ?? '').split(',').some((one) => one.trim().replace(/^W\//, '') === tag);
}

import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactsSchema } from '../src/contract/artifacts.ts';
import { buildApp } from '../src/server/app.ts';
import { artifacts, files, versions } from '../src/server/db/schema.ts';

const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
afterAll(() => Promise.all([app.close(), db.$client.end()]));
beforeEach(async () => {
  await db.delete(artifacts);
  await db.delete(files);
});

const newId = () => crypto.randomUUID();
const page = (title: string) => `<!doctype html><title>${title}</title>`;
const put = (id: string, title: string) =>
  app.inject({
    method: 'PUT',
    url: `/api/artifacts/${id}/file`,
    headers: { 'content-type': 'text/html' },
    payload: page(title),
  });
const titles = async () => {
  const response = await app.inject({ method: 'GET', url: '/api/artifacts' });
  return artifactsSchema.parse(response.json()).items.map(({ title }) => title);
};
const shown = async (id: string) =>
  (await app.inject({ method: 'GET', url: `/api/artifacts/${id}/page` })).body;

/** What each version of an artifact holds, with the oldest first. */
const kept = async (id: string) => {
  const rows = await db
    .select({ number: versions.number, bytes: files.bytes })
    .from(versions)
    .innerJoin(files, eq(files.hash, versions.fileHash))
    .where(eq(versions.artifactId, id))
    .orderBy(asc(versions.number));
  return rows.map(({ number, bytes }) => [number, bytes.toString()]);
};

test('each file that comes in is a version, and the newest one shows', async () => {
  const id = newId();
  for (const title of ['One', 'Two', 'One']) await put(id, title);

  expect(await kept(id)).toEqual([
    [1, page('One')],
    [2, page('Two')],
    [3, page('One')],
  ]);
  expect(await shown(id)).toContain('<title>One</title>');
  expect(await titles()).toEqual(['One']);
  // The content that came twice is there once.
  expect(await db.$count(files)).toBe(2);
});

test('the same file twice in a row gives no new version', async () => {
  const id = newId();
  await put(id, 'One');
  const again = await put(id, 'One');

  expect(again.statusCode).toBe(200);
  expect(await kept(id)).toHaveLength(1);
});

test('files that come in at once each get a number', async () => {
  const id = newId();
  const all = ['One', 'Two', 'Three', 'Four'];
  const answers = await Promise.all(all.map((title) => put(id, title)));

  expect(answers.map(({ statusCode }) => statusCode)).toEqual([200, 200, 200, 200]);
  expect((await kept(id)).map(([number]) => number)).toEqual([1, 2, 3, 4]);
});

test('a title that was typed stays when a new file comes', async () => {
  const id = newId();
  await put(id, 'One');
  await db.update(artifacts).set({ title: 'Typed', hasOwnTitle: true });
  await put(id, 'Two');

  expect(await titles()).toEqual(['Typed']);
  expect(await shown(id)).toContain('<title>Two</title>');
});

test('100 MB is the most for all files, with older versions and removed artifacts', async () => {
  const removed = newId();
  await put(removed, 'Removed');
  await db.update(artifacts).set({ removedAt: sql`now()` });
  const room = page('Fits').length;
  const [{ used = 0 } = {}] = await db.select({ used: sql`sum(size)`.mapWith(Number) }).from(files);
  const size = 100_000_000 - used - room;
  await db.insert(files).values({ hash: 'large', bytes: Buffer.from(''), size });

  const id = newId();
  expect((await put(id, 'Larger')).statusCode).toBe(413);
  expect(await titles()).toEqual([]);
  expect((await put(id, 'Fits')).statusCode).toBe(200);
  expect((await put(id, 'Next')).json().message).toContain('no room');
  // A content that is there already takes no room.
  expect((await put(newId(), 'Fits')).statusCode).toBe(200);
  expect(await titles()).toEqual(['Fits', 'Fits']);
});

test('a new version empties the old columns, so an old file is never taken for a new one', async () => {
  const id = newId();
  await put(id, 'One');
  await db.execute(sql`update artifacts set file = 'x', size = 1, hash = 'old'`);
  await put(id, 'Two');

  const { rows } = await db.$client.query('select file, size, hash from artifacts');
  expect(rows).toEqual([{ file: null, size: null, hash: null }]);
});

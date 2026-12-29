import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactSchema, artifactsSchema, PER_PAGE } from '../src/contract/artifacts.ts';
import { versionsSchema } from '../src/contract/versions.ts';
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

const get = (url: string, headers = {}) =>
  app.inject({ method: 'GET', url: `/api/artifacts/${url}`, headers });
const goBack = (id: string, version: number, newest: number) =>
  app.inject({
    method: 'PUT',
    url: `/api/artifacts/${id}/shown`,
    payload: { version, newest },
  });
const listed = async (id: string, after = '') =>
  versionsSchema.parse((await get(`${id}/versions${after}`)).json());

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

test('lists the versions with the newest first, page by page', async () => {
  const id = newId();
  await put(id, 'One');
  const rows = Array.from({ length: PER_PAGE }, (_, i) => ({ artifactId: id, number: i + 2 }));
  const [{ hash: fileHash = '' } = {}] = await db.select({ hash: files.hash }).from(files);
  await db.insert(versions).values(rows.map((row) => ({ ...row, fileHash, note: 'Same' })));

  const first = await listed(id);
  expect(first.items).toHaveLength(PER_PAGE);
  expect(first.items[0]).toMatchObject({ number: PER_PAGE + 1, note: 'Same' });
  const second = await listed(id, `?after=${encodeURIComponent(first.next ?? '')}`);
  expect(second).toMatchObject({
    items: [{ number: 1, size: page('One').length, note: null }],
    next: null,
  });
  expect((await get(`${id}/versions/1`)).json()).toEqual(second.items[0]);
});

test('goes back to an older version with one more version, and once', async () => {
  const id = newId();
  for (const title of ['One', 'Two']) await put(id, title);
  const back = artifactSchema.parse((await goBack(id, 1, 2)).json());
  expect(back).toMatchObject({ title: 'One', version: 3, versions: 3 });
  expect(await shown(id)).toContain('<title>One</title>');
  expect((await listed(id)).items[0]).toMatchObject({ number: 3, note: 'Back to version 1' });
  expect(await db.$count(files)).toBe(2);

  // Sent again after a lost answer.
  expect((await goBack(id, 1, 2)).json()).toEqual(back);
  expect((await goBack(id, 9, 3)).statusCode).toBe(404);
  await db.update(artifacts).set({ title: 'Typed', hasOwnTitle: true });
  expect((await goBack(id, 2, 3)).json()).toMatchObject({ title: 'Typed', version: 4 });
});

test('going back hides no version that came in meanwhile', async () => {
  const id = newId();
  for (const title of ['One', 'Two', 'Three']) await put(id, title);
  const refused = await goBack(id, 1, 2);
  expect(refused.statusCode).toBe(409);
  expect(refused.json().message).toContain('Version 3 came in');
  expect(await shown(id)).toContain('<title>Three</title>');
});

test('gives an older version to a frame as the newest one, and nothing of what is removed', async () => {
  const id = newId();
  for (const title of ['One', 'Two']) await put(id, title);
  const older = await get(`${id}/versions/1/page`, { 'sec-fetch-dest': 'iframe' });
  const newest = await get(`${id}/page`, { 'sec-fetch-dest': 'iframe' });
  expect(older.body).toContain('<title>One</title>');
  for (const name of ['content-security-policy', 'x-content-type-options', 'cache-control']) {
    expect(older.headers[name]).toBe(newest.headers[name]);
  }
  expect(older.headers['content-security-policy']).toContain('sandbox');
  const alone = await get(`${id}/versions/1/page`, { 'sec-fetch-dest': 'document' });
  expect(alone.headers.location).toBe(`/a/${id}?version=1`);

  await db.update(artifacts).set({ removedAt: sql`now()` });
  for (const what of ['versions', 'versions/1', 'versions/1/page']) {
    expect((await get(`${id}/${what}`)).statusCode).toBe(404);
  }
  expect((await goBack(id, 1, 2)).statusCode).toBe(404);
});

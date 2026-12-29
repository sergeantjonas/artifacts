import { createHash } from 'node:crypto';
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
const put = (id: string, title: string, to = app) =>
  to.inject({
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

/** Stores a file as the app did before it had versions. */
const putWithoutVersion = (id: string, title: string) => {
  const file = Buffer.from(page(title));
  const old = { title, file, size: file.length, hash: `hash of ${title}` };
  return db
    .insert(artifacts)
    .values({ id, ...old })
    .onConflictDoUpdate({ target: artifacts.id, set: old });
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

test('a file from the app without versions becomes one, before the first answer', async () => {
  const [added, replaced, wentBack, same] = [newId(), newId(), newId(), newId()];
  for (const id of [replaced, wentBack, same]) await put(id, 'One');
  await put(wentBack, 'Two');
  await putWithoutVersion(added, 'Added');
  await putWithoutVersion(replaced, 'Late');
  // The content of version 1, stored once more after version 2.
  const [one] = await db
    .select()
    .from(files)
    .where(sql`bytes = ${Buffer.from(page('One'))}`);
  await db.update(artifacts).set({ hash: one?.hash }).where(eq(artifacts.id, wentBack));

  // In the place of the server that ran before, and with a file for one of them at once.
  const next = buildApp({ logger: false });
  const list = () => next.inject({ method: 'GET', url: '/api/artifacts' });
  const [first, second] = await Promise.all([list(), list(), put(replaced, 'Two', next)]);
  await next.close();

  for (const response of [first, second]) expect(response.json().items).toHaveLength(4);
  expect(await kept(added)).toEqual([[1, page('Added')]]);
  expect(await kept(replaced)).toEqual([
    [1, page('One')],
    [2, page('Late')],
    [3, page('Two')],
  ]);
  expect((await kept(wentBack)).at(-1)).toEqual([3, page('One')]);
  expect(await kept(same)).toHaveLength(1);
});

test('a check of the server makes no version, and a request does, also after one that failed', async () => {
  const id = newId();
  await putWithoutVersion(id, 'Late');
  const next = buildApp({ logger: false });
  const status = async (url: string) => (await next.inject({ method: 'GET', url })).statusCode;

  expect(await status('/health')).toBe(200);
  expect(await kept(id)).toEqual([]);
  await db.execute(sql`alter table versions rename to away`);
  try {
    expect(await status('/api/artifacts')).toBe(500);
  } finally {
    await db.execute(sql`alter table away rename to versions`);
  }
  expect(await status('/api/artifacts')).toBe(200);
  await next.close();
  expect(await kept(id)).toEqual([[1, page('Late')]]);
});

test('the app without versions finds the newest file where it reads it', async () => {
  const id = newId();
  for (const title of ['One', 'Two']) await put(id, title);

  const { title, file, size, hash } = artifacts;
  const [row] = await db.select({ title, file, size, hash }).from(artifacts);
  expect(row).toMatchObject({
    title: 'Two',
    size: page('Two').length,
    hash: createHash('sha256').update(page('Two')).digest('hex'),
  });
  expect(row?.file.toString()).toBe(page('Two'));
});

test('the old columns can be empty', async () => {
  const id = newId();
  await put(id, 'One');
  for (const column of ['file', 'size', 'hash']) {
    await db.execute(
      sql`alter table artifacts alter column ${sql.identifier(column)} drop not null`,
    );
  }
  await db.execute(sql`update artifacts set file = null, size = null, hash = null`);

  const next = buildApp({ logger: false });
  const list = await next.inject({ method: 'GET', url: '/api/artifacts' });
  await next.close();
  expect(list.json().items).toHaveLength(1);
  expect(await shown(id)).toContain('<title>One</title>');
  expect((await put(id, 'Two')).statusCode).toBe(200);
  expect(await kept(id)).toHaveLength(2);
});

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactsSchema } from '../src/contract/artifacts.ts';
import { overviewSchema } from '../src/contract/folders.ts';
import { buildApp } from '../src/server/app.ts';
import { artifacts, files, folders, versions } from '../src/server/db/schema.ts';

const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
afterAll(() => Promise.all([app.close(), db.$client.end()]));

const learning = crypto.randomUUID();
const home = crypto.randomUUID();
const gone = crypto.randomUUID();

const get = (url: string) => app.inject({ method: 'GET', url });
const titles = async (query: Record<string, string> = {}) => {
  const response = await get(`/api/artifacts?${new URLSearchParams(query)}`);
  return artifactsSchema.parse(response.json()).items.map(({ title }) => title);
};

/** Each with its folder, and the oldest change first. */
const ROWS: [title: string, folderId?: string][] = [
  ['Tides', learning],
  ['Loans at 100% of the price', home],
  ['Loans at 100 euro', home],
  ['In a removed folder', gone],
  ['In no folder'],
  ['Tides, an older try', learning],
];

beforeEach(async () => {
  await db.delete(artifacts);
  await db.delete(files);
  await db.delete(folders);
  await db.insert(folders).values([
    { id: learning, name: 'Learning' },
    { id: home, name: 'home' },
    { id: gone, name: 'Gone', removedAt: sql`now()` },
  ]);
  const all = ROWS.map(([title, folderId], i) => ({
    id: crypto.randomUUID(),
    title,
    folderId,
    // Added in the other order, because only the change counts.
    createdAt: new Date(Date.UTC(2026, 0, 20 - i)),
    changedAt: new Date(Date.UTC(2026, 1, 1 + i)),
  }));
  await db.insert(artifacts).values(all);
  await db.insert(files).values([
    { hash: 'a', bytes: Buffer.from('a'), size: 1000 },
    { hash: 'b', bytes: Buffer.from('b'), size: 200 },
  ]);
  await db.insert(versions).values(
    all.map(({ id, title }) => ({
      artifactId: id,
      number: 1,
      fileHash: title.startsWith('Loans') ? 'b' : 'a',
    })),
  );
});

test('the list has the newest change first', async () => {
  expect(await titles()).toEqual(ROWS.map(([title]) => title).reverse());
});

test('an artifact says its folder and how many versions it has', async () => {
  const [last] = artifactsSchema.parse((await get('/api/artifacts')).json()).items;
  await app.inject({
    method: 'PUT',
    url: `/api/artifacts/${last?.id}/file`,
    headers: { 'content-type': 'text/html' },
    payload: '<!doctype html><title>Another</title>',
  });

  expect((await get(`/api/artifacts/${last?.id}`)).json()).toMatchObject({
    folder: { id: learning, name: 'Learning' },
    versions: 2,
  });
});

test('a folder has its own list, and what was in a removed one is in none', async () => {
  expect(await titles({ folder: learning })).toEqual(['Tides, an older try', 'Tides']);
  expect(await titles({ folder: 'none' })).toEqual(['In no folder', 'In a removed folder']);
  expect(await titles({ folder: gone })).toEqual([]);
  expect((await get('/api/artifacts?folder=other')).statusCode).toBe(400);
});

test('a search looks in titles, in the open folder only, for exactly what was typed', async () => {
  expect(await titles({ q: 'TIDES' })).toHaveLength(2);
  expect(await titles({ q: 'tides', folder: home })).toEqual([]);
  expect(await titles({ q: '100%' })).toEqual(['Loans at 100% of the price']);
  expect(await titles({ q: '100_' })).toEqual([]);
  expect(await titles({ q: '\\' })).toEqual([]);
  expect((await get('/api/artifacts?q=%00')).statusCode).toBe(400);
});

test('the overview counts what is in each folder, and all files with those of removed ones', async () => {
  await db.update(artifacts).set({ removedAt: sql`now()` }).where(sql`title like 'Loans%'`);

  expect(overviewSchema.parse((await get('/api/overview')).json())).toEqual({
    folders: [
      { id: home, name: 'home', artifacts: 0 },
      { id: learning, name: 'Learning', artifacts: 2 },
    ],
    artifacts: 4,
    inNoFolder: 2,
    used: 1200,
    // Two artifacts and a folder.
    removed: 3,
  });
});

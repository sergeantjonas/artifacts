import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactsSchema } from '../src/contract/artifacts.ts';
import { overviewSchema } from '../src/contract/folders.ts';
import { buildApp } from '../src/server/app.ts';
import { artifacts, files, folders } from '../src/server/db/schema.ts';

const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
afterAll(() => Promise.all([app.close(), db.$client.end()]));
beforeEach(async () => {
  await db.delete(artifacts);
  await db.delete(files);
  await db.delete(folders);
});

const newId = () => crypto.randomUUID();
const get = async (url: string) => (await app.inject({ method: 'GET', url })).json();
const put = (id: string, title: string, headers: Record<string, string> = {}) =>
  app.inject({
    method: 'PUT',
    url: `/api/artifacts/${id}/file`,
    headers: { 'content-type': 'text/html', ...headers },
    payload: `<!doctype html><title>${title}</title>`,
  });
const folder = (id: string, name: string) =>
  app.inject({ method: 'PUT', url: `/api/folders/${id}`, payload: { name } });
const names = async () =>
  overviewSchema.parse(await get('/api/overview')).folders.map(({ name }) => name);

test('a file comes in with a title and a folder, and a next file leaves both alone', async () => {
  const [id, home] = [newId(), newId()];
  await folder(home, 'Home');
  const along = { 'artifact-title': encodeURIComponent('Één 🌊'), 'artifact-folder': home };
  const first = (await put(id, 'From the file', along)).json();
  const second = (await put(id, 'Another')).json();

  expect(first).toMatchObject({ title: 'Één 🌊', folder: { id: home, name: 'Home' } });
  expect(second).toMatchObject({ title: 'Één 🌊', folder: { id: home }, versions: 2 });
});

test('the same file sent again takes the title and the folder that come with it', async () => {
  const [id, home] = [newId(), newId()];
  await folder(home, 'Home');
  const first = (await put(id, 'One', { 'artifact-folder': 'none' })).json();
  const again = await put(id, 'One', { 'artifact-title': 'Typed', 'artifact-folder': home });

  expect(first.folder).toBeNull();
  expect(again.json()).toEqual({
    ...first,
    title: 'Typed',
    folder: { id: home, name: 'Home' },
  });
});

test('refuses a title or a folder that cannot be, and then keeps nothing', async () => {
  const gone = newId();
  await folder(gone, 'Gone');
  await db.update(folders).set({ removedAt: sql`now()` });
  for (const [header, value, status, path] of [
    ['artifact-title', '100% sure', 400, 'title'],
    ['artifact-title', '%E9', 400, 'title'],
    ['artifact-title', '%20', 400, 'title'],
    ['artifact-title', 'a%00b', 400, 'title'],
    ['artifact-title', 'a'.repeat(201), 400, 'title'],
    ['artifact-folder', newId(), 409, 'folder'],
    ['artifact-folder', gone, 409, 'folder'],
  ] as const) {
    const response = await put(newId(), 'One', { [header]: value });
    expect(response.statusCode, value).toBe(status);
    expect(response.json().issues[0].path).toEqual([path]);
  }
  expect(await db.$count(artifacts)).toBe(0);
  expect(await db.$count(files)).toBe(0);
});

test('finds an artifact with the same title, whole and in any case', async () => {
  await put(newId(), 'Tides');
  await put(newId(), 'Tides, part 2');
  const { items } = artifactsSchema.parse(await get('/api/artifacts?title=TIDES'));

  expect(items.map(({ title }) => title)).toEqual(['Tides']);
});

test('makes a folder once, and gives it another name', async () => {
  const id = newId();
  const first = await folder(id, '  Learning ');
  expect(first.json()).toEqual({ id, name: 'Learning' });
  await folder(id, 'Learning');
  expect(await names()).toEqual(['Learning']);
  await folder(id, 'Reading');
  expect(await names()).toEqual(['Reading']);
  for (const name of ['', '   ', 'a'.repeat(61), 'a\u0000b']) {
    expect((await folder(newId(), name)).statusCode).toBe(400);
  }
});

test('two folders never have the same name, also when both come at once', async () => {
  const answers = await Promise.all(['Home', 'home', 'HOME'].map((name) => folder(newId(), name)));

  expect(answers.map(({ statusCode }) => statusCode).sort()).toEqual([200, 409, 409]);
  const refused = answers.find(({ statusCode }) => statusCode === 409);
  expect(refused?.json().issues[0]).toMatchObject({ in: 'body', path: ['name'] });
  expect(await names()).toHaveLength(1);
});

test('a removed folder takes no name, and its name is free', async () => {
  const id = newId();
  await folder(id, 'Home');
  await db.update(folders).set({ removedAt: sql`now()` }).where(eq(folders.id, id));

  expect((await folder(id, 'Other')).statusCode).toBe(409);
  expect((await folder(newId(), 'Home')).statusCode).toBe(200);
});

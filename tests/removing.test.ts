import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactSchema, artifactsSchema, PER_PAGE } from '../src/contract/artifacts.ts';
import { removedArtifactsSchema, removedFoldersSchema } from '../src/contract/removed.ts';
import { versionsSchema } from '../src/contract/versions.ts';
import { buildApp } from '../src/server/app.ts';
import { artifacts, files, folders, versions } from '../src/server/db/schema.ts';

const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
afterAll(() => Promise.all([app.close(), db.$client.end()]));
beforeEach(async () => {
  await db.delete(artifacts);
  await db.delete(files);
  await db.delete(folders);
});

type Method = 'GET' | 'PUT' | 'PATCH' | 'DELETE';
const send = (method: Method, url: string, payload?: object) =>
  app.inject({ method, url, ...(payload && { payload }) });
const page = (title: string) => `<!doctype html><title>${title}</title>`;
const put = (id: string, title: string) =>
  app.inject({
    method: 'PUT',
    url: `/api/artifacts/${id}/file`,
    headers: { 'content-type': 'text/html' },
    payload: page(title),
  });
const added = async (...titles: string[]) => {
  const id = crypto.randomUUID();
  for (const title of titles) await put(id, title);
  return id;
};
const madeFolder = async (name: string) => {
  const id = crypto.randomUUID();
  await send('PUT', `/api/folders/${id}`, { name });
  return id;
};
const remove = (id: string, removed = true) =>
  send('PUT', `/api/artifacts/${id}/removed`, { removed });
const removeFolder = (id: string, body: object = { removed: true }) =>
  send('PUT', `/api/folders/${id}/removed`, body);
const list = async (query = '') =>
  artifactsSchema.parse((await send('GET', `/api/artifacts${query}`)).json()).items;
const removed = async () =>
  removedArtifactsSchema.parse((await send('GET', '/api/removed')).json()).items;
const one = async (id: string) =>
  artifactSchema.parse((await send('GET', `/api/artifacts/${id}`)).json());

test('changes the title or the folder, and leaves the other and the order alone', async () => {
  const [older, newer] = [await added('Older'), await added('Newer')];
  const home = await madeFolder('Home');
  const before = await one(older);
  await send('PATCH', `/api/artifacts/${older}`, { folder: home });
  await send('PATCH', `/api/artifacts/${older}`, { title: ' Typed ' });

  expect(await one(older)).toEqual({
    ...before,
    title: 'Typed',
    folder: { id: home, name: 'Home' },
  });
  expect((await list()).map(({ id }) => id)).toEqual([newer, older]);
  await put(older, 'From the file');
  expect((await one(older)).title).toBe('Typed');
  await send('PATCH', `/api/artifacts/${older}`, { folder: 'none' });
  expect((await one(older)).folder).toBeNull();
  // Moving alone does not make the title one that was typed.
  await send('PATCH', `/api/artifacts/${newer}`, { folder: home });
  await put(newer, 'Next title');
  expect((await one(newer)).title).toBe('Next title');
});

test('refuses to change what is removed, or to move into a folder that is', async () => {
  const [id, home] = [await added('One'), await madeFolder('Home')];
  await removeFolder(home);
  const moved = await send('PATCH', `/api/artifacts/${id}`, { folder: home, title: 'Lost' });
  expect(moved.statusCode).toBe(409);
  expect(moved.json().issues[0].path).toEqual(['folder']);
  expect((await one(id)).title).toBe('One');

  await remove(id);
  expect((await send('PATCH', `/api/artifacts/${id}`, { title: 'x' })).statusCode).toBe(404);
  await remove(id, false);
  expect((await one(id)).title).toBe('One');
});

test('takes back an artifact with all its versions, in the place where it was', async () => {
  const id = await added('One', 'Two');
  const other = await added('Other');
  const before = await list();
  await remove(id);
  const [first] = await removed();
  await remove(id);

  expect((await list()).map((artifact) => artifact.id)).toEqual([other]);
  expect(await removed()).toEqual([
    {
      id,
      title: 'Two',
      size: page('One').length + page('Two').length,
      // A second time changes nothing.
      removedAt: first?.removedAt,
    },
  ]);
  await remove(id, false);
  expect(await list()).toEqual(before);
  expect(await removed()).toEqual([]);
  expect((await remove(crypto.randomUUID())).statusCode).toBe(404);
});

test('what was removed comes page by page, with the last one first', async () => {
  const all = Array.from({ length: PER_PAGE + 1 }, (_, i) => ({
    id: crypto.randomUUID(),
    title: `Removed ${i}`,
    removedAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
  }));
  await db.insert(artifacts).values(all);
  const first = removedArtifactsSchema.parse((await send('GET', '/api/removed')).json());
  const after = encodeURIComponent(first.next ?? '');
  const second = removedArtifactsSchema.parse(
    (await send('GET', `/api/removed?after=${after}`)).json(),
  );

  expect(first.items).toHaveLength(PER_PAGE);
  expect(second.next).toBeNull();
  const titles = [...first.items, ...second.items].map(({ title }) => title);
  expect(titles).toEqual(all.map(({ title }) => title).reverse());
});

test('a removed folder keeps what is in it, but for what was moved since', async () => {
  const home = await madeFolder('Home');
  const [stays, moves] = [await added('Stays'), await added('Moves')];
  const other = await madeFolder('Other');
  for (const id of [stays, moves]) await send('PATCH', `/api/artifacts/${id}`, { folder: home });
  await removeFolder(home);

  expect(await list('?folder=none')).toHaveLength(2);
  const gone = removedFoldersSchema.parse((await send('GET', '/api/removed/folders')).json());
  expect(gone.items).toMatchObject([{ id: home, name: 'Home', artifacts: 2 }]);
  await send('PATCH', `/api/artifacts/${moves}`, { folder: other });
  await removeFolder(home, { removed: false });

  expect((await list(`?folder=${home}`)).map(({ id }) => id)).toEqual([stays]);
  expect((await list(`?folder=${other}`)).map(({ id }) => id)).toEqual([moves]);
});

test('a folder whose name is in use by now comes back under another one', async () => {
  const home = await madeFolder('Home');
  await removeFolder(home);
  await madeFolder('HOME');

  const refused = await removeFolder(home, { removed: false });
  expect(refused.statusCode).toBe(409);
  expect(refused.json().issues[0].path).toEqual(['name']);
  const back = await removeFolder(home, { removed: false, name: 'Home, before' });
  expect(back.statusCode).toBe(200);
  expect((await send('GET', '/api/overview')).json()).toMatchObject({
    folders: [{ name: 'HOME' }, { name: 'Home, before' }],
    removed: 0,
  });
});

test('an artifact whose address on claude.ai another one has cannot come back', async () => {
  const [first, second] = [await added('One'), await added('Two')];
  const claudeId = crypto.randomUUID();
  await db.update(artifacts).set({ claudeId }).where(eq(artifacts.id, first));
  await remove(first);
  await db.update(artifacts).set({ claudeId }).where(eq(artifacts.id, second));

  expect((await remove(first, false)).statusCode).toBe(409);
  expect(await removed()).toHaveLength(1);
});

test('removes for good only what is removed, and leaves the files that others show', async () => {
  const id = await added('Shared', 'Alone');
  const other = await added('Shared');
  expect((await send('DELETE', `/api/removed/${id}`)).statusCode).toBe(409);
  expect(await db.$count(versions)).toBe(3);

  await remove(id);
  const answer = await send('DELETE', `/api/removed/${id}`);
  expect(answer.json()).toEqual({ freed: page('Alone').length });
  expect((await send('DELETE', `/api/removed/${id}`)).statusCode).toBe(404);
  expect((await remove(id, false)).statusCode).toBe(404);
  expect((await send('GET', `/api/artifacts/${other}/page`)).body).toContain('Shared');
  expect(await db.$count(files)).toBe(1);
});

test('taking back and removing for good at once end in one of the two', async () => {
  for (let round = 0; round < 15; round += 1) {
    const id = await added(`Round ${round}`);
    await remove(id);
    const [back, gone] = await Promise.all([
      remove(id, false),
      send('DELETE', `/api/removed/${id}`),
    ]);

    const statuses = [back.statusCode, gone.statusCode];
    expect([
      [200, 409],
      [404, 200],
    ]).toContainEqual(statuses);
    const shown = await send('GET', `/api/artifacts/${id}/page`);
    expect(shown.statusCode).toBe(back.statusCode === 200 ? 200 : 404);
  }
});

test('a file that comes in while the same content goes for good is kept', async () => {
  for (let round = 0; round < 15; round += 1) {
    const title = `Same ${round}`;
    const [id, next] = [await added(title), crypto.randomUUID()];
    await remove(id);
    const answers = await Promise.all([send('DELETE', `/api/removed/${id}`), put(next, title)]);

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([200, 200]);
    expect((await send('GET', `/api/artifacts/${next}/page`)).body).toContain(title);
  }
});

test('a new version and a removal at once lose neither', async () => {
  for (let round = 0; round < 15; round += 1) {
    const id = await added('One');
    const [sent] = await Promise.all([put(id, 'Two'), remove(id)]);
    await remove(id, false);

    // It came in first, or it was refused. Refused, the page still has it.
    // With a 404 it came in, and was removed before the answer.
    expect([200, 404, 409]).toContain(sent.statusCode);
    expect((await one(id)).versions).toBe(sent.statusCode === 409 ? 1 : 2);
  }
});

const versionsOf = async (id: string) =>
  versionsSchema.parse((await send('GET', `/api/artifacts/${id}/versions`)).json()).items;
const removeVersion = (id: string, number: number) =>
  send('DELETE', `/api/artifacts/${id}/versions/${number}`);

test('removes a version for good, with every other one that has the same file', async () => {
  const id = await added('Old', 'Other', 'Old', 'Newest');
  const elsewhere = await added('Old', 'Shows');
  expect(await versionsOf(id)).toMatchObject([
    { number: 4, alikeHere: 0, alikeElsewhere: 0, stays: true },
    { number: 3, alikeHere: 1, alikeElsewhere: 1, stays: false },
    { number: 2, alikeHere: 0, alikeElsewhere: 0, stays: false },
    { number: 1, alikeHere: 1, alikeElsewhere: 1, stays: false },
  ]);
  const answer = await removeVersion(id, 1);

  expect(answer.json()).toEqual({ freed: page('Old').length });
  expect((await versionsOf(id)).map(({ number }) => number)).toEqual([4, 2]);
  expect((await versionsOf(elsewhere)).map(({ number }) => number)).toEqual([2]);
  expect((await removeVersion(id, 1)).statusCode).toBe(404);
  // No number comes twice.
  await put(id, 'Next');
  expect(await one(id)).toMatchObject({ version: 5, versions: 3 });
});

test('keeps every version whose file shows, also in another or a removed artifact', async () => {
  const id = await added('Here', 'Elsewhere', 'Here');
  const other = await added('Elsewhere');
  await remove(other);
  for (const number of [1, 2, 3]) expect((await removeVersion(id, number)).statusCode).toBe(409);
  expect((await versionsOf(id)).map(({ stays }) => stays)).toEqual([true, true, true]);

  await send('DELETE', `/api/removed/${other}`);
  await remove(id);
  expect((await removeVersion(id, 2)).statusCode).toBe(404);
  await remove(id, false);
  expect((await removeVersion(id, 2)).statusCode).toBe(200);
});

test('a version that goes while the same file comes in again loses nothing', async () => {
  for (let round = 0; round < 15; round += 1) {
    const id = await added(`Old ${round}`, `New ${round}`);
    const [gone, sent] = await Promise.all([removeVersion(id, 1), put(id, `Old ${round}`)]);
    // It went first, or what came in shows it.
    expect([200, 409]).toContain(gone.statusCode);
    expect(sent.statusCode).toBe(200);
    expect(await one(id)).toMatchObject({ version: 3, versions: gone.statusCode === 200 ? 2 : 3 });
    const shown = await send('GET', `/api/artifacts/${id}/page`);
    expect(shown.body).toContain(`Old ${round}`);
  }
});

test('a version that goes while its file shows again ends in one of the two', async () => {
  for (let round = 0; round < 15; round += 1) {
    const id = await added(`Old ${round}`, `New ${round}`);
    const [gone, back] = await Promise.all([
      removeVersion(id, 1),
      send('PUT', `/api/artifacts/${id}/shown`, { version: 1, newest: 2 }),
    ]);
    expect([
      [200, 404],
      [409, 200],
    ]).toContainEqual([gone.statusCode, back.statusCode]);
    const shown = await send('GET', `/api/artifacts/${id}/page`);
    expect(shown.body).toContain(back.statusCode === 200 ? `Old ${round}` : `New ${round}`);
  }
});

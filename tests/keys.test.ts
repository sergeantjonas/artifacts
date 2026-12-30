import { createHash, randomBytes } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactSchema } from '../src/contract/artifacts.ts';
import {
  COUNTS_AT_LEAST,
  cameInListSchema,
  foundSchema,
  keysSchema,
  MOST_A_DAY,
  storedSchema,
} from '../src/contract/keys.ts';
import { versionsSchema } from '../src/contract/versions.ts';
import { buildApp } from '../src/server/app.ts';
import * as schema from '../src/server/db/schema.ts';
import { keep } from '../src/server/keep.ts';

const { artifacts, files, folders, keyAdditions, keys } = schema;

const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
afterAll(() => Promise.all([app.close(), db.$client.end()]));
beforeEach(async () => {
  await db.delete(artifacts);
  await db.delete(files);
  await db.delete(folders);
  await db.delete(keys);
});

const newId = () => crypto.randomUUID();
const page = (title: string, more = '') => `<!doctype html><title>${title}</title>${more}`;
const get = async (url: string) => (await app.inject({ method: 'GET', url })).json();
const send = (url: string, payload?: object) =>
  app.inject({ method: 'PUT', url, ...(payload && { payload }) });

/** As the page makes one. */
async function newKey(name = 'Laptop') {
  const [id, key] = [newId(), `artifacts_${randomBytes(32).toString('base64url')}`];
  const hash = createHash('sha256').update(key).digest('hex');
  expect((await send(`/api/keys/${id}`, { name, hash })).statusCode).toBe(200);
  return { id, key, hash };
}
const withKey = (key: string, method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string) =>
  app.inject({
    method,
    url: `/api/with-key${url}`,
    headers: { authorization: `Bearer ${key}` },
  });
const store = (key: string, id: string, payload: string | Buffer, along = {}) =>
  app.inject({
    method: 'PUT',
    url: `/api/with-key/artifacts/${id}/file`,
    headers: { 'content-type': 'text/html', authorization: `Bearer ${key}`, ...along },
    payload,
  });
const put = (id: string, title: string) =>
  app.inject({
    method: 'PUT',
    url: `/api/artifacts/${id}/file`,
    headers: { 'content-type': 'text/html' },
    payload: page(title),
  });
const makeFolder = async (name: string) => {
  const id = newId();
  await send(`/api/folders/${id}`, { name });
  return id;
};
const cameIn = async (id: string) =>
  cameInListSchema.parse(await get(`/api/keys/${id}/versions`)).items;

test('a key stores a page, a new version of it, finds it and reads it', async () => {
  const { id: keyId, key } = await newKey();
  await makeFolder('Learning');
  const id = newId();
  const along = {
    'artifact-folder': 'learning',
    'artifact-note': encodeURIComponent('Eén deel erbij'),
    'artifact-origin': 'platform',
    'artifact-session': 'abc',
  };
  const first = storedSchema.parse((await store(key, id, page('Tides'), along)).json());
  const second = (await store(key, id, page('Ebb'), { 'artifact-folder': 'Learning' })).json();
  const again = (await store(key, id, page('Ebb'))).json();

  expect(first).toEqual({ id, title: 'Tides', version: 1, isNew: true });
  expect(second).toEqual({ id, title: 'Ebb', version: 2, isNew: true });
  expect(again).toEqual({ ...second, isNew: false });

  const found = foundSchema.parse((await withKey(key, 'GET', '/artifacts?q=eb')).json());
  expect(found.items).toMatchObject([{ id, title: 'Ebb', folder: 'Learning', version: 2 }]);
  const file = await withKey(key, 'GET', `/artifacts/${id}/file`);
  expect(file.body).toBe(page('Ebb'));
  // A browser that gets there may not show it: nothing keeps it in a sandbox.
  expect(file.headers).toMatchObject({
    'content-type': 'application/octet-stream',
    'x-content-type-options': 'nosniff',
  });

  const versions = versionsSchema.parse(await get(`/api/artifacts/${id}/versions`)).items;
  expect(versions).toMatchObject([
    { number: 2, note: null, key: 'Laptop', origin: null },
    { number: 1, note: 'Eén deel erbij', key: 'Laptop', origin: 'platform' },
  ]);
  const [used] = keysSchema.parse(await get('/api/keys')).items;
  expect(used).toMatchObject({ id: keyId, added: 2 * COUNTS_AT_LEAST, endedAt: null });
  expect(used?.lastUsedAt).not.toBeNull();
});

test('nobody gets in without a key, or with one that ended', async () => {
  const { id, key, hash } = await newKey();
  await put(id, 'One');
  const wrong = [
    undefined,
    'Bearer',
    `Bearer ${key}x`,
    `bearer ${key}`,
    `Bearer ${hash}`,
    'Basic x',
  ];
  for (const url of ['/artifacts', `/artifacts/${id}/file`]) {
    for (const authorization of wrong) {
      const headers = authorization === undefined ? {} : { authorization };
      const response = await app.inject({ method: 'GET', url: `/api/with-key${url}`, headers });
      expect([url, authorization, response.statusCode]).toEqual([url, authorization, 401]);
    }
  }
  expect((await store('', id, page('Two'))).statusCode).toBe(401);

  const ended = (await send(`/api/keys/${id}/ended`)).json();
  expect(ended.endedAt).not.toBeNull();
  expect((await send(`/api/keys/${id}/ended`)).json()).toEqual(ended);
  expect((await withKey(key, 'GET', '/artifacts')).statusCode).toBe(401);
  expect((await store(key, id, page('Two'))).statusCode).toBe(401);
  // Sending the form again does not open it either.
  await send(`/api/keys/${id}`, { name: 'Laptop', hash });
  expect((await withKey(key, 'GET', '/artifacts')).statusCode).toBe(401);
  expect((await get(`/api/artifacts/${id}`)).title).toBe('One');
});

test('a key that ends while a file is on its way keeps that file out', async () => {
  const { id: keyId } = await newKey();
  await send(`/api/keys/${keyId}/ended`);
  const by = { keyId, origin: undefined, session: undefined, note: undefined };
  const along = { title: undefined, folderId: undefined, by };
  const late = keep(db as never, newId(), Buffer.from(page('Late')), along);
  await expect(late).rejects.toMatchObject({ statusCode: 401 });
  expect(await db.$count(artifacts)).toBe(0);
});

test('a key does not remove, move, rename, go back, or make folders and keys', async () => {
  const { key } = await newKey();
  const id = newId();
  await store(key, id, page('One'));
  await store(key, id, page('Two'));
  const before = artifactSchema.parse(await get(`/api/artifacts/${id}`));
  const paths = ['', `/artifacts/${id}`, `/artifacts/${id}/removed`, `/artifacts/${id}/shown`];
  paths.push(`/artifacts/${id}/versions/1`, `/removed/${id}`, `/folders/${id}`, `/keys/${id}`);
  for (const path of paths) {
    for (const method of ['PUT', 'POST', 'PATCH', 'DELETE'] as const) {
      expect([path, (await withKey(key, method, path)).statusCode]).toEqual([path, 404]);
    }
  }

  const home = await makeFolder('Home');
  const moved = await store(key, id, page('Three'), { 'artifact-folder': 'Home' });
  expect(moved.statusCode).toBe(409);
  expect(await get(`/api/artifacts/${id}`)).toEqual(before);
  // A title that somebody typed stays, and so does the folder that the artifact was put in.
  await app.inject({
    method: 'PATCH',
    url: `/api/artifacts/${id}`,
    payload: { title: 'Typed', folder: home },
  });
  await store(key, id, page('Three'), { 'artifact-title': 'Sent' });
  expect(await get(`/api/artifacts/${id}`)).toMatchObject({
    title: 'Typed',
    folder: { id: home },
    version: 3,
  });
  await send(`/api/artifacts/${id}/removed`, { removed: true });
  expect((await store(key, id, page('Four'))).statusCode).toBe(409);
});

test('refuses what holds a secret, and what does not fit, and then keeps nothing', async () => {
  const { key } = await newKey();
  const refused = async (payload: string, along = {}) => {
    const response = await store(key, newId(), payload, along);
    return `${response.statusCode} ${response.json().message}`;
  };
  // Put together here, or the checks of GitHub would find them in this file.
  const secret = ['gh', 'p_', 'a'.repeat(36)].join('');
  const said = await refused(page('One', `\n<p>${secret}`));
  expect(said).toBe('422 Not kept, because it seems to hold a key of GitHub on line 2.');
  expect(said).not.toContain(secret);
  expect(await refused(page('One', key))).toMatch(/^422 .*a key of this app/);
  expect(await refused('no page')).toMatch(/^400 /);
  expect(await refused(page('One'), { 'artifact-folder': 'Nowhere' })).toMatch(
    /^404 There is no folder “Nowhere”/,
  );
  expect(await refused(page('One'), { 'artifact-note': '%E9' })).toMatch(/^400 artifact-note/);
  expect(await refused(page('One'), { 'artifact-note': 'a%00b' })).toMatch(/^400 artifact-note/);
  expect(await db.$count(artifacts)).toBe(0);
  expect(await db.$count(keyAdditions)).toBe(0);
});

test('a key adds 100 MB in 24 hours, also when some of it is removed for good', async () => {
  const { id: keyId, key } = await newKey();
  const other = await newKey('Cloud');
  const large = (letter: string) => page(letter, letter.repeat(4_900_000));
  // Most of it is there already, so that four large ones are enough.
  await db.insert(keyAdditions).values({ keyId, size: 80_000_000 });
  const ids = [newId(), newId(), newId(), newId()];
  for (const [i, id] of ids.entries()) {
    expect((await store(key, id, large(String(i)))).statusCode).toBe(200);
  }
  // What was the same content counts too, but for little.
  expect((await store(key, newId(), large('0'))).statusCode).toBe(200);
  const [gone = ''] = ids;
  await send(`/api/artifacts/${gone}/removed`, { removed: true });
  await app.inject({ method: 'DELETE', url: `/api/removed/${gone}` });

  const refused = await store(key, newId(), large('5'));
  expect(refused.statusCode).toBe(413);
  expect(refused.json().message).toMatch(/at most 100 MB in 24 hours.* again on .*\d\d:\d\d/);
  expect((await store(other.key, newId(), page('Other'))).statusCode).toBe(200);
  // The owner is not held back.
  expect((await put(newId(), 'Mine')).statusCode).toBe(200);

  const added = async () =>
    keysSchema.parse(await get('/api/keys')).items.find(({ id }) => id === keyId)?.added ?? 0;
  expect(await added()).toBeLessThanOrEqual(MOST_A_DAY);
  await db
    .update(keyAdditions)
    .set({ addedAt: sql`now() - interval '25 hours'` })
    .where(eq(keyAdditions.keyId, keyId));
  expect(await added()).toBe(0);
  expect((await store(key, newId(), large('5'))).statusCode).toBe(200);
});

test('shows what came in with a key, and what it takes to undo that', async () => {
  const { id: keyId, key } = await newKey();
  const other = await newKey('Cloud');
  const [mine, its] = [newId(), newId()];
  await put(mine, 'Mine');
  await store(key, mine, page('Worse'), { 'artifact-origin': 'platform' });
  await store(key, its, page('Its own'));
  await store(other.key, newId(), page('Elsewhere'));

  expect(await cameIn(keyId)).toMatchObject([
    { artifact: { id: its }, number: 1, newest: 1, shows: true, before: null },
    { artifact: { id: mine }, number: 2, newest: 2, shows: true, before: 1, origin: 'platform' },
  ]);

  await send(`/api/artifacts/${mine}/shown`, { version: 1, newest: 2 });
  await send(`/api/artifacts/${its}/removed`, { removed: true });
  expect(await cameIn(keyId)).toMatchObject([
    { artifact: { id: its, isRemoved: true } },
    { artifact: { id: mine, title: 'Mine' }, newest: 3, shows: false },
  ]);
  expect((await app.inject(`/api/keys/${newId()}/versions`)).statusCode).toBe(404);
});

test('an id has one key, and no answer holds its hash', async () => {
  const { id, hash } = await newKey();
  const taken = await send(`/api/keys/${id}`, { name: 'Other', hash: hash.replace(/./g, 'a') });
  expect(taken.statusCode).toBe(409);
  expect((await app.inject('/api/keys')).body).not.toContain(hash);
});

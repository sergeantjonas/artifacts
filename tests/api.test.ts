import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeEach, expect, test } from 'vitest';
import { artifactSchema, artifactsSchema, MOST_BYTES } from '../src/contract/artifacts.ts';
import { buildApp } from '../src/server/app.ts';
import { artifacts, files, versions } from '../src/server/db/schema.ts';

// Every test file has a database of its own, with all migrations and no data.
const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
afterAll(() => Promise.all([app.close(), db.$client.end()]));
beforeEach(async () => {
  await db.delete(artifacts);
  await db.delete(files);
});

const PAGE = '<!doctype html><title>Tides &amp; sliders</title><h1>Tides</h1>';
const newId = () => crypto.randomUUID();
const get = (url: string, headers = {}) => app.inject({ method: 'GET', url, headers });
const put = (id: string, payload: string | Buffer, headers = {}) =>
  app.inject({
    method: 'PUT',
    url: `/api/artifacts/${id}/file`,
    headers: { 'content-type': 'text/html', ...headers },
    payload,
  });
const remove = () => db.update(artifacts).set({ removedAt: sql`now()` });
const list = async (query = '') =>
  artifactsSchema.parse((await get(`/api/artifacts${query}`)).json());

test('a file that is sent makes an artifact, with the title that is in it', async () => {
  const id = newId();
  const response = await put(id, PAGE);

  expect(response.statusCode).toBe(200);
  const made = artifactSchema.parse(response.json());
  expect(made).toMatchObject({ id, title: 'Tides & sliders', size: PAGE.length });
  expect((await list()).items).toEqual([made]);
  expect((await get(`/api/artifacts/${id}`)).json()).toEqual(made);
});

test('a file for an id that is there shows from then on, in the same place', async () => {
  const id = newId();
  const first = (await put(id, PAGE)).json();
  const second = (await put(id, '<!doctype html><title>Ebb</title>')).json();

  expect(second).toMatchObject({ title: 'Ebb', createdAt: first.createdAt });
  expect((await list()).items).toHaveLength(1);
  expect((await get(`/api/artifacts/${id}/page`)).body).not.toContain('<h1>Tides</h1>');
});

test('the list comes page by page, with the newest first', async () => {
  const all = Array.from({ length: 51 }, (_, i) => ({
    id: newId(),
    title: `Artifact ${i}`,
    changedAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
  }));
  await db.insert(artifacts).values(all);
  await db.insert(files).values({ hash: 'a', bytes: Buffer.from(PAGE), size: PAGE.length });
  await db
    .insert(versions)
    .values(all.map(({ id }) => ({ artifactId: id, number: 1, fileHash: 'a' })));

  const first = await list();
  const second = await list(`?after=${encodeURIComponent(first.next ?? '')}`);

  const titles = [...first.items, ...second.items].map(({ title }) => title);
  expect(titles).toEqual(all.map(({ title }) => title).reverse());
  expect(first.items).toHaveLength(50);
  expect(second.next).toBeNull();
});

test('a removed artifact is in no list and no route, and takes no file', async () => {
  const id = newId();
  await put(id, PAGE);
  await remove();

  expect((await list()).items).toEqual([]);
  expect((await get(`/api/artifacts/${id}`)).statusCode).toBe(404);
  expect((await get(`/api/artifacts/${id}/page`)).statusCode).toBe(404);
  expect((await put(id, PAGE)).statusCode).toBe(409);
});

test('refuses a file that is too large, of another type, or no page', async () => {
  const id = newId();

  expect((await put(id, PAGE.padEnd(MOST_BYTES + 1))).statusCode).toBe(413);
  const drawing = await put(id, '<svg><title>A drawing</title></svg>');
  expect(drawing.statusCode).toBe(400);
  expect(drawing.json().issues).toEqual([
    { in: 'body', path: ['file'], message: expect.stringContaining('not an HTML page') },
  ]);
  expect((await put(id, PAGE, { 'content-type': 'image/png' })).statusCode).toBe(415);
  expect((await put(id, '{}', { 'content-type': 'application/json' })).statusCode).toBe(415);
  expect((await list()).items).toEqual([]);
  expect((await put(id, PAGE.padEnd(MOST_BYTES))).statusCode).toBe(200);
});

test('refuses a file that the page of another site sends, or an artifact in its sandbox', async () => {
  const headers = [{ 'sec-fetch-site': 'cross-site' }, { origin: 'null' }];
  for (const from of headers) expect((await put(newId(), PAGE, from)).statusCode).toBe(403);
  expect((await list()).items).toEqual([]);
});

test('an artifact goes out in its sandbox, with a stand-in for storage after its doctype', async () => {
  const id = newId();
  await put(id, PAGE);
  const response = await get(`/api/artifacts/${id}/page`, { 'sec-fetch-dest': 'iframe' });

  expect(response.statusCode).toBe(200);
  expect(response.headers).toMatchObject({
    'content-type': 'text/html; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'cache-control': 'private, no-cache',
  });
  const policy = String(response.headers['content-security-policy']).split('; ');
  expect(policy).toContainEqual(expect.stringMatching(/^sandbox allow-scripts /));
  expect(policy.join()).not.toContain('allow-same-origin');
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("form-action 'none'");
  expect(policy).toContain("frame-ancestors 'self'");
  expect(response.body).toMatch(
    /^<!doctype html><script data-mark="\w+" [\s\S]*<\/script><title>Tides/,
  );
});

test('each artifact has a mark of its own, and only the app itself fills a frame', async () => {
  const [id, other] = [newId(), newId()];
  for (const one of [id, other]) await put(one, PAGE);
  await put(id, PAGE.replace('Tides', 'Tides, better'));
  const open = async (path: string, site?: string, around = path.slice(0, 36)) => {
    const { body, headers } = await get(`/api/artifacts/${path}/page`, {
      'sec-fetch-dest': 'iframe',
      ...(site && { 'sec-fetch-site': site }),
      ...(around && { referer: `https://artifacts.test/a/${around}?version=1` }),
    });
    const [, mark, rest = ''] = /data-mark="(\w+)"([^>]*)>/.exec(body) ?? [];
    return { mark, isFromApp: rest.includes('data-from-app'), etag: headers.etag };
  };
  const app = await open(id, 'same-origin');
  expect(app.isFromApp).toBe(true);
  expect((await open(`${id}/versions/1`, 'same-origin')).mark).toBe(app.mark);
  expect(await open(id.toUpperCase(), 'same-origin', id)).toEqual(app);
  expect((await open(other, 'same-origin')).mark).not.toBe(app.mark);
  const others = [
    ['cross-site'],
    ['same-site'],
    ['none'],
    [],
    ['same-origin', other],
    ['same-origin', ''],
  ];
  for (const [site, around] of others) {
    const one = await open(id, site, around);
    expect(one).toMatchObject({ mark: app.mark, isFromApp: false });
    // A browser keeps the two apart.
    expect(one.etag).not.toBe(app.etag);
  }
});

test('a visit to an artifact by itself goes to the page of the app, also when it is kept', async () => {
  const id = newId();
  await put(id, PAGE);
  const { etag } = (await get(`/api/artifacts/${id}/page`)).headers;

  for (const goesTo of ['document', 'object', 'embed', 'script']) {
    const response = await get(`/api/artifacts/${id}/page`, {
      'sec-fetch-dest': goesTo,
      'if-none-match': String(etag),
    });
    expect(response.statusCode).toBe(302);
    expect(response.headers).toMatchObject({ location: `/a/${id}`, 'cache-control': 'no-store' });
  }
});

test('an artifact is sent once, and again after its file changed', async () => {
  const id = newId();
  await put(id, PAGE);
  const ask = (headers = {}) => get(`/api/artifacts/${id}/page`, headers);
  const { etag } = (await ask()).headers;
  const packed = await ask({ 'accept-encoding': 'gzip, br' });

  expect(packed.headers['content-encoding']).toBe('br');
  expect(packed.headers.etag).not.toBe(etag);
  const same = await ask({ 'if-none-match': `W/${etag}` });
  expect(same.statusCode).toBe(304);
  expect(same.headers['content-security-policy']).toContain('sandbox');

  await put(id, `${PAGE}!`);
  expect((await ask({ 'if-none-match': String(etag) })).statusCode).toBe(200);
});

test('every other answer lets a frame go to artifacts only, and stands in no frame', async () => {
  for (const url of ['/api/artifacts', `/api/artifacts/${newId()}/page`, '/health', '/nothing']) {
    const { headers } = await app.inject({ method: 'GET', url, headers: { host: 'example.test' } });
    expect(headers['content-security-policy']).toBe(
      "frame-src http://example.test/api/artifacts/; frame-ancestors 'none'",
    );
  }
});

test('an unknown path under /api gives a 404 as JSON', async () => {
  const response = await get('/api/nothing-here');

  expect(response.statusCode).toBe(404);
  expect(response.headers['content-type']).toContain('application/json');
  expect(response.json()).toMatchObject({ statusCode: 404, error: 'Not Found' });
});

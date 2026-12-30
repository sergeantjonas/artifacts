import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { drizzle } from 'drizzle-orm/node-postgres';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { cameInListSchema } from '../src/contract/keys.ts';
import { buildApp } from '../src/server/app.ts';
import { artifacts } from '../src/server/db/schema.ts';

// The command itself, against the app. A `security` of its own stands in for the keychain.

const run = promisify(execFile);
const COMMAND = resolve(import.meta.dirname, '../bin/artifact');
const PAGE = '<!doctype html><title>Tides</title><p>Ebb & flood';
const [keyId, key] = [crypto.randomUUID(), `artifacts_${randomBytes(32).toString('base64url')}`];

const db = drizzle(process.env.DATABASE_URL ?? '');
const app = buildApp({ logger: false });
let home = '';
let site = '';

beforeAll(async () => {
  await app.listen({ host: '127.0.0.1', port: 0 });
  site = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const hash = createHash('sha256').update(key).digest('hex');
  await app.inject({ method: 'PUT', url: `/api/keys/${keyId}`, payload: { name: 'Laptop', hash } });

  home = await mkdtemp(join(tmpdir(), 'artifact-'));
  for (const folder of ['bin', 'garden', 'office', '.claude/bin', '.claude/work']) {
    await mkdir(join(home, folder), { recursive: true });
  }
  await writeFile(
    join(home, 'bin/security'),
    `#!/bin/sh\n[ "$3" = "${site.slice(7)}" ] && echo ${key}\n`,
  );
  await chmod(join(home, 'bin/security'), 0o755);
  await mkdir(join(home, 'any'));
  await writeFile(join(home, 'any/security'), `#!/bin/sh\necho ${key}\n`);
  await chmod(join(home, 'any/security'), 0o755);
  await writeFile(
    join(home, '.claude/bin/git-identities.sh'),
    'case "$2" in */office*) echo work ;; *) echo personal ;; esac\n',
  );
  await writeFile(join(home, '.claude/git-identities.conf'), 'work example.com me@example.com\n');
  await writeFile(
    join(home, '.claude/work/words.txt'),
    Buffer.from('\xef\xbb\xbfFirst\n# names\n\ncaf\xe9\nAcme \r\nroad map\n', 'latin1'),
  );
  await writeFile(join(home, 'garden/page.html'), PAGE);
  await writeFile(join(home, 'office/page.html'), PAGE);
});
afterAll(async () => {
  await Promise.all([app.close(), db.$client.end(), rm(home, { recursive: true })]);
});

/** All that the command said, to look for the key in it. */
const said: string[] = [];

async function artifact(args: string[], { cwd = 'garden', env = {} } = {}) {
  const PATH = `${join(home, 'bin')}:${process.env.PATH}`;
  const options = {
    cwd: join(home, cwd),
    env: { PATH, HOME: home, ARTIFACTS_SITE: site, CLAUDE_CODE_SESSION_ID: 'a-session', ...env },
  };
  const { failed, stdout, stderr } = await run(COMMAND, args, options).then(
    (done) => ({ failed: false, ...done }),
    (error) => ({ failed: true, stdout: String(error.stdout), stderr: String(error.stderr) }),
  );
  said.push(stdout, stderr);
  return { failed, stdout, stderr };
}

test('stores a page, a new version of it, finds it and gives it back', async () => {
  await app.inject({
    method: 'PUT',
    url: `/api/folders/${crypto.randomUUID()}`,
    payload: { name: 'Één map' },
  });
  const first = await artifact([
    'put',
    'page.html',
    '--folder',
    'één map',
    '--note',
    '100% "nieuw"',
  ]);
  expect(first).toMatchObject({ failed: false, stderr: '' });
  const [address = '', said] = first.stdout.split('\n');
  expect(address).toMatch(new RegExp(`^${site}/a/[0-9a-f-]{36}$`));
  expect(said).toBe('Tides, version 1');

  await writeFile(join(home, 'garden/next.html'), PAGE.replace('Tides', 'Tides & moons'));
  const second = await artifact(['put', 'next.html', '--id', address]);
  expect(second.stdout).toBe(`${address}\nTides & moons, version 2\n`);
  const again = await artifact(['put', 'next.html', '--id', address]);
  expect(again.stdout).toContain('version 2, the same page as before');

  expect((await artifact(['list', 'moons'])).stdout).toMatch(/\tv2\t.*\tÉén map\tTides & moons\n$/);
  expect((await artifact(['list', 'nowhere'])).stdout).toBe('Nothing found.\n');
  expect((await artifact(['get', address])).stdout).toBe(PAGE.replace('Tides', 'Tides & moons'));

  const answer = await app.inject(`/api/keys/${keyId}/versions`);
  expect(cameInListSchema.parse(answer.json()).items).toMatchObject([
    { number: 2, note: null, origin: 'garden', session: 'a-session' },
    { number: 1, note: '100% "nieuw"', origin: 'garden', session: 'a-session' },
  ]);
});

test('refuses work, wherever it shows', async () => {
  const before = await db.$count(artifacts);
  await symlink(join(home, 'office/page.html'), join(home, 'garden/link.html'));
  const refused = async (args: string[], options = {}) => {
    const { failed, stderr } = await artifact(['put', ...args], options);
    expect(failed).toBe(true);
    return stderr;
  };
  expect(await refused(['page.html'], { cwd: 'office' })).toContain('office is work');
  expect(await refused(['../office/page.html'])).toContain('office is work');
  expect(await refused(['link.html'])).toContain('office is work');
  expect(await refused(['../garden/page.html'], { cwd: 'office' })).toContain('office is work');
  for (const words of [
    'for ACME.',
    'acme_portal',
    'MyAcme2',
    'road&nbsp;map',
    'road&#160;map',
    'the first',
    'road\n  map',
  ]) {
    await writeFile(join(home, 'garden/named.html'), `${PAGE} ${words}`);
    expect(await refused(['named.html']), words).toContain('names something of work');
  }
  expect(await refused(['page.html', '--note', 'For the Road  Map'])).toContain('of work');

  // Without the list or the script nothing says that it is no work.
  const elsewhere = await mkdtemp(join(tmpdir(), 'artifact-'));
  const env = { HOME: elsewhere };
  expect(await refused(['page.html'], { env })).toContain('git-identities.sh is missing');
  await mkdir(join(elsewhere, '.claude/bin'), { recursive: true });
  await writeFile(join(elsewhere, '.claude/bin/git-identities.sh'), 'echo personal\n');
  expect(await refused(['page.html'], { env })).toContain('names no work');
  await writeFile(join(elsewhere, '.claude/git-identities.conf'), 'work a.example\n');
  expect(await refused(['page.html'], { env })).toContain('names no work');
  await writeFile(join(elsewhere, '.claude/git-identities.conf'), 'work a.example me\n');
  expect(await refused(['page.html'], { env })).toContain('words.txt is missing');
  await rm(elsewhere, { recursive: true });
  for (const args of [['list'], ['get', crypto.randomUUID()]]) {
    expect((await artifact(args, { cwd: 'office' })).stderr).toContain('office is work');
  }
  expect(await db.$count(artifacts)).toBe(before);
});

test('looks for work everywhere but in the data of a picture or a font', async () => {
  const data = 'AAAAacmeAAA=';
  const picture = `<img src="data:image/webp;base64,${data}">`;
  const put = async (text: string, env = {}) => {
    await writeFile(join(home, 'garden/embedded.html'), `${PAGE} ${text}`);
    return artifact(['put', 'embedded.html'], { env });
  };
  const types = ['avif', 'gif', 'jpeg', 'jpg', 'png', 'webp'].map((name) => `image/${name}`);
  types.push('font/otf', 'font/ttf', 'font/woff', 'font/woff2', 'font/woff2;charset=utf-8');
  for (const type of types) {
    const twice = `<style>a{src:url(data:${type};base64,${data})}</style>`.repeat(2);
    expect(await put(twice), type).toMatchObject({ failed: false, stderr: '' });
  }
  const address = `data:image/png;base64,${data}`;
  const closed = `<img src='${address}'><img src=${address}><i style="a:url(&quot;${address}&quot;)">
    <i style="a:url(&#39;${address}&#39;)"><i style="a:url(&#x27;${address}&#x27;)">
    <script>const pictures = [\`${address}\`, "<img src=\\"${address}\\">"]</script>`;
  const { stdout } = await put(closed);
  // What is stored is the page itself, with its pictures.
  expect((await artifact(['get', stdout.split('\n')[0] ?? ''])).stdout).toBe(`${PAGE} ${closed}`);

  for (const text of [
    `${picture} for Acme`,
    `Acme ${picture}`,
    `${picture}<script>const name = 'acme'</script>`,
    `<script>const picture = '${data}'</script>`,
    `<img src="data:image/svg+xml,<svg><text>Acme</text></svg>">`,
    `<img src="data:image/svg+xml;base64,${data}">`,
    `<iframe src="data:text/html;base64,${data}">`,
    `<a href="data:application/pdf;base64,${data}">`,
    `<img src="data:image/png,${data}">`,
    '"data:image/png;base64,AAAA==acme"',
    '"data:image/png;base64,AAAA acme"',
    '"data:image/png;base64,AAAA-acme"',
    '"data:image/png;base64,AAAA.acme"',
    '"data:image/png;base64,AAAA\nacme"',
    '"data:image/png;base64,AAAAroad map"',
    '"data:image/png;base64,AAAAroad&nbsp;map"',
    '"data:image/png;base64,AAAAroad\nmap"',
    `"metadata:image/png;base64,${data}"`,
    `<p title="see data:image/png;base64,${data}">`,
    `<p title="see&nbsp;data:image/png;base64,${data}">`,
    `"https://example.com/data:image/png;base64,${data}"`,
    `${picture}\0acme`,
  ]) {
    expect((await put(text)).stderr, text).toContain('names something of work');
  }

  // A `sed` that fails on the step that takes the data out.
  await mkdir(join(home, 'broken'));
  await writeFile(
    join(home, 'broken/sed'),
    '#!/bin/sh\ncase "$*" in *base64*) exit 1 ;; esac\nexec /usr/bin/sed "$@"\n',
  );
  await chmod(join(home, 'broken/sed'), 0o755);
  const PATH = `${join(home, 'broken')}:${join(home, 'bin')}:${process.env.PATH}`;
  expect((await put('', { PATH })).stderr).toContain('the look for words of work failed');
});

test('gives the key to the app and to nobody else, and shows it nowhere', async () => {
  for (const ARTIFACTS_SITE of [
    'http://artifacts.vyoh.gg',
    'https://example.com',
    'http://127.0.0.1:80@example.com',
    'http://localhost:80.example.com',
  ]) {
    const { failed, stderr } = await artifact(['list'], { env: { ARTIFACTS_SITE } });
    expect([failed, stderr]).toEqual([true, expect.stringContaining('not an address of the app')]);
  }
  // The real key stays away from whatever else listens on this machine.
  const other = await artifact(['list'], { env: { ARTIFACTS_SITE: 'http://127.0.0.1:2' } });
  expect(other.stderr).toContain('no key in the keychain');
  const wrong = await artifact(['get', crypto.randomUUID()]);
  expect(wrong).toMatchObject({
    failed: true,
    stdout: '',
    stderr: 'artifact: There is no such artifact.\n',
  });
  const away = await artifact(['put', 'page.html'], {
    env: { ARTIFACTS_SITE: 'http://127.0.0.1:1', PATH: `${join(home, 'any')}:${process.env.PATH}` },
  });
  expect(away.stderr).toMatch(/no answer came.*--id [0-9a-f-]{36}/);
  expect(said.join('\n')).toContain('Tides, version 1');
  expect(said.join('\n')).not.toContain(key.slice(10));
});

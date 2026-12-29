import { expect, test } from 'vitest';
import { secretsIn } from '../src/contract/secrets.ts';

const found = (text: string) => secretsIn(Buffer.from(text));
const letters = (count: number) => 'a1B2'.repeat(count).slice(0, count);

// Put together here, or the checks of GitHub would find them in this file.
const SECRETS = [
  ['-----BEGIN RSA PRIV', 'ATE KEY-----'],
  ['-----BEGIN PGP PRIV', 'ATE KEY BLOCK-----'],
  ['github_', `pat_${letters(60)}`],
  ['glp', `at-${letters(20)}`],
  ['sk-', `ant-${letters(20)}`],
  ['sk-', `proj-${letters(20)}`],
  ['AKI', `A${'A1'.repeat(8)}`],
  ['AIz', `a${letters(35)}`],
  ['sk_', `live_${letters(20)}`],
  ['xox', `b-${letters(10)}`],
  ['np', `m_${letters(36)}`],
  ['eyJ', `${letters(12)}.eyJ${letters(12)}.${letters(12)}`],
  ['postgres://', 'me:hunter2@example.com/db'],
] as const;

test('finds the known shapes, wherever they stand', () => {
  for (const [start, rest] of SECRETS) {
    expect(found(`one\ntwo "${start}${rest}"`), start).toEqual([expect.stringMatching(/line 2$/)]);
  }
});

test('leaves alone what only looks a little like one', () => {
  for (const text of [
    'https://cdn.jsdelivr.net/npm/react@19/index.js',
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;600',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a page can hold one as text.
    'const url = `https://${user}:${password}@${host}`',
    'http://localhost:5173/@vite/client',
    '-----BEGIN PUBLIC KEY-----',
    `data:image/png;base64,${letters(4000)}`,
    'task-ant-colony-optimisation-of-routes',
  ]) {
    expect(found(text), text).toEqual([]);
  }
});

test('takes no longer than a moment for any 5 MB', () => {
  for (const part of [
    'eyJ-',
    'eyJaaaaaaaaaa.eyJaaaaaaaaaa!',
    'a+',
    'a://b:c',
    '-----BEGIN ',
    'xoxb-',
    '\n',
  ]) {
    const file = Buffer.from(part.repeat(5_000_000 / part.length));
    const start = performance.now();
    secretsIn(file);
    expect(performance.now() - start, part).toBeLessThan(1500);
  }
});

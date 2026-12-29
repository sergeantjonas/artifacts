import { createHash, randomBytes } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { add } from './adding.ts';

// Against the server of the image, which every test shares. So each name is used once.
const unique = (words: string) => `${words} ${crypto.randomUUID().slice(0, 8)}`;
const html = (title: string, text = title) =>
  `<!doctype html><title>${title}</title><p>${text}</p>`;
const dialog = (page: Page) => page.getByRole('dialog');
const message = (page: Page, text: string) =>
  page.getByRole('listitem').filter({ hasText: text }).last();
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const cameIn = (page: Page, title: string) =>
  page.getByRole('region', { name: 'What came in with it' }).getByRole('listitem').filter({
    hasText: title,
  });

async function makeKey(request: APIRequestContext, name: string) {
  const [id, key] = [crypto.randomUUID(), `artifacts_${randomBytes(32).toString('base64url')}`];
  const hash = createHash('sha256').update(key).digest('hex');
  await request.put(`/api/keys/${id}`, { data: { name, hash } });
  return { id, key };
}
const store = (request: APIRequestContext, key: string, id: string, data: string, along = {}) =>
  request.put(`/api/with-key/artifacts/${id}/file`, {
    headers: { 'content-type': 'text/html', authorization: `Bearer ${key}`, ...along },
    data,
  });

test('makes a key that works, shows it once, and ends it', async ({ page, request }) => {
  const [name, title] = [unique('Laptop'), unique('By a program')];
  const sent: string[] = [];
  page.on('request', (one) => sent.push(`${one.url()} ${one.postData() ?? ''}`));
  await page.goto('/');
  await page.getByRole('link', { name: 'Keys' }).click();
  await page.getByRole('button', { name: 'New key' }).click();
  await dialog(page).getByLabel('Name').fill(name);
  await dialog(page).getByRole('button', { name: 'Make it' }).click();
  await expect(dialog(page)).toContainText('does not show again');
  const key = await dialog(page).getByLabel('Key', { exact: true }).inputValue();
  expect(key).toMatch(/^artifacts_[\w-]{43}$/);
  expect(sent.join('\n')).not.toContain(key.slice(10));

  expect((await store(request, key, crypto.randomUUID(), html(title))).status()).toBe(200);
  await dialog(page).getByRole('button', { name: 'Close' }).first().click();
  await expect(dialog(page)).toBeHidden();
  expect(await page.content()).not.toContain(key.slice(10));

  await page.getByRole('link', { name }).click();
  await expect(cameIn(page, title)).toContainText('Version 1');
  await page.getByRole('button', { name: 'End this key' }).click();
  await dialog(page).getByRole('button', { name: 'End it' }).click();
  await expect(message(page, 'is ended')).toBeVisible();
  await expect(heading(page, name)).toBeFocused();
  await expect(page.getByRole('button', { name: 'End this key' })).toBeHidden();
  expect((await store(request, key, crypto.randomUUID(), html(title))).status()).toBe(401);
  await page.getByRole('link', { name: 'All keys' }).click();
  await expect(page.getByRole('region', { name: 'Ended' })).toContainText(name);
});

test('undoes what came in with a key, one by one', async ({ page, request }) => {
  const [mine, its] = [unique('Mine'), unique('Its own')];
  const { id: keyId, key } = await makeKey(request, unique('Leaked'));
  const id = await add(request, html(mine, 'good'));
  await store(request, key, id, html(mine, 'bad'), {
    'artifact-note': 'Shorter',
    'artifact-origin': 'platform',
  });
  await store(request, key, crypto.randomUUID(), html(its));

  await page.goto(`/keys/${keyId}`);
  await expect(cameIn(page, mine)).toContainText(/Shorter.*Version 2 · .* · in platform/s);
  await cameIn(page, mine).getByRole('button', { name: 'Go back to version 1' }).click();
  await expect(message(page, 'shows version 1 again')).toBeVisible();
  await expect(cameIn(page, mine)).toContainText('Version 3 shows now');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();

  await cameIn(page, its).getByRole('button', { name: 'Remove' }).click();
  await expect(cameIn(page, its)).toContainText('Removed');
  await message(page, `Removed “${its}”`).getByRole('button', { name: 'Undo' }).click();
  await expect(cameIn(page, its).getByRole('button', { name: 'Remove' })).toBeVisible();

  await cameIn(page, mine).getByRole('link', { name: mine }).click();
  await expect(page.frameLocator('iframe').getByText('bad')).toBeVisible();
  await page
    .getByRole('button', { name: /Version|v2/ })
    .first()
    .click();
  const panel = page.getByRole('complementary', { name: 'Versions' });
  await expect(panel.getByRole('link', { name: /^2/ })).toContainText(/Leaked .*, in platform/);
});

test('warns when a page that someone adds seems to hold a secret', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const choose = (text: string) =>
    dialog(page)
      .locator('input[type=file]')
      .setInputFiles({ name: 'page.html', mimeType: 'text/html', buffer: Buffer.from(text) });
  await choose(html('Secret', ['gh', 'p_', 'a'.repeat(36)].join('')));
  await expect(dialog(page)).toContainText('seems to hold a key of GitHub on line 1');
  await choose(html('None'));
  await expect(dialog(page)).not.toContainText('seems to hold');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no accessibility errors, ${colorScheme}, and fits at 320 px`, async ({
    page,
    request,
  }) => {
    // A dialog that is still appearing is paler.
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 640 });
    const { id, key } = await makeKey(request, unique('A long name of a key somewhere'));
    await store(
      request,
      key,
      crypto.randomUUID(),
      html(unique('Donaudampfschifffahrtsgesellschaft')),
      {
        'artifact-origin': 'platform',
        'artifact-session': crypto.randomUUID(),
      },
    );
    const check = async () => {
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    };
    await page.goto(`/keys/${id}`);
    await expect(page.getByRole('button', { name: /^Remove/ })).toBeVisible();
    await check();
    await page.getByRole('button', { name: 'End this key' }).click();
    await check();
    await page.goto('/keys');
    await expect(page.getByRole('link', { name: 'A long name' }).first()).toBeVisible();
    await check();
    await page.getByRole('button', { name: 'New key' }).click();
    await dialog(page).getByLabel('Name').fill(unique('Shown'));
    await dialog(page).getByRole('button', { name: 'Make it' }).click();
    await expect(dialog(page)).toContainText('does not show again');
    await check();
  });
}

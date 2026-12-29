import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { add } from './adding.ts';

// Against the server of the image, which every test shares. So each name is used once.
const unique = (words: string) => `${words} ${crypto.randomUUID().slice(0, 8)}`;
const html = (title: string) => `<!doctype html><title>${title}</title>`;
const dialog = (page: Page) => page.getByRole('dialog');
const message = (page: Page, text: string) =>
  page.getByRole('listitem').filter({ hasText: text }).last();
const row = (page: Page, title: string) => page.getByRole('link', { name: title });
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

async function makeFolder(request: APIRequestContext, name: string): Promise<string> {
  const id = crypto.randomUUID();
  await request.put(`/api/folders/${id}`, { data: { name } });
  return id;
}
const remove = (request: APIRequestContext, id: string) =>
  request.put(`/api/artifacts/${id}/removed`, { data: { removed: true } });

async function openChange(page: Page, title: string): Promise<void> {
  // Other tests add too, so it can be far down.
  await page.getByRole('searchbox').fill(title);
  await page.getByRole('button', { name: `Change ${title}` }).press('Enter');
  await expect(dialog(page)).toBeVisible();
}

async function changeFolder(page: Page, name: string, isMobile: boolean): Promise<void> {
  if (isMobile) await page.getByLabel('Folder', { exact: true }).selectOption('change');
  else await page.getByRole('button', { name: `Change the folder ${name}` }).click();
}

test('changes a title and moves to a new folder', async ({ page, request }) => {
  const [title, next, folder] = [unique('Before'), unique('After'), unique('Shelf')];
  await add(request, html(title));
  await page.goto('/');
  await openChange(page, title);
  await expect(dialog(page).getByLabel('Title')).toBeFocused();
  await dialog(page).getByLabel('Title').fill(next);
  await dialog(page).getByLabel('Folder', { exact: true }).selectOption('new');
  await dialog(page).getByLabel('Name of the new folder').fill(folder);
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page)).toBeHidden();
  // Its row is gone, because the search was for the title from before.
  await expect(row(page, title)).toBeHidden();
  await expect(heading(page, 'Artifacts')).toBeFocused();

  await page.getByRole('searchbox').fill(next);
  await expect(row(page, next)).toContainText(folder);
});

test('gives the focus back to the row that stays in the list', async ({ page, request }) => {
  const title = unique('Stays here');
  await add(request, html(title));
  await page.goto('/');
  await openChange(page, title);
  await dialog(page).getByLabel('Title').fill(`${title}, typed`);
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: `Change ${title}, typed` })).toBeFocused();
});

test('removes an artifact, and Undo brings it back', async ({ page, request }) => {
  const title = unique('Heating');
  await add(request, html(title));
  await page.goto('/');
  await openChange(page, title);
  await dialog(page).getByRole('button', { name: 'Remove' }).click();

  await expect(message(page, `Removed “${title}”`)).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(heading(page, 'Artifacts')).toBeFocused();
  await expect(row(page, title)).toBeHidden();
  await message(page, `Removed “${title}”`).getByRole('button', { name: 'Undo' }).click();
  await expect(row(page, title)).toBeVisible();
});

test('Undo still works from another page, and can be tried again', async ({ page, request }) => {
  const [title, other] = [unique('Undone'), unique('Other')];
  const id = await add(request, html(title));
  await add(request, html(other));
  await page.goto('/');
  await openChange(page, title);
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(message(page, 'Removed')).toBeVisible();
  await page.getByRole('searchbox').fill(other);
  await row(page, other).click();
  await expect(heading(page, other)).toBeVisible();

  await page.route('**/removed', (route) => route.abort());
  await message(page, 'Removed').getByRole('button', { name: 'Undo' }).click();
  await expect(message(page, 'The server did not answer')).toBeVisible();
  await page.unroute('**/removed');
  await message(page, 'The server did not answer').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => (await request.get(`/api/artifacts/${id}`)).status()).toBe(200);
});

test('says that another tab removed it, and keeps what is typed', async ({ page, request }) => {
  const title = unique('Two tabs');
  const id = await add(request, html(title));
  await page.goto('/');
  await openChange(page, title);
  await remove(request, id);
  await dialog(page).getByLabel('Title').fill('Typed');
  await dialog(page).getByRole('button', { name: 'Save' }).click();

  await expect(dialog(page).getByRole('alert')).toContainText('no such artifact');
  await expect(dialog(page).getByLabel('Title')).toHaveValue('Typed');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Throw it away' }).click();
  await expect(row(page, title)).toBeHidden();
});

test('a folder that goes while the form is open changes no choice', async ({ page, request }) => {
  const [title, first, second] = [unique('Stays'), unique('0 first'), unique('Zz')];
  const other = await makeFolder(request, first);
  const folder = await makeFolder(request, second);
  const id = await add(request, html(title));
  await request.patch(`/api/artifacts/${id}`, { data: { folder } });
  await page.goto('/');
  await openChange(page, title);
  await dialog(page).getByLabel('Folder', { exact: true }).selectOption('none');
  await dialog(page).getByLabel('Folder', { exact: true }).selectOption(folder);
  for (const id of [folder, other]) {
    await request.put(`/api/folders/${id}/removed`, { data: { removed: true } });
  }
  // Coming back to the tab asks for the folders again, once they are old.
  await page.clock.install();
  await page.clock.fastForward(120_000);
  const asked = page.waitForResponse('**/api/overview');
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );
  const { folders } = await (await asked).json();
  expect(folders.map((one: { id: string }) => one.id)).not.toContain(folder);
  // The one that nobody chose is gone from the choice by then.
  await expect(dialog(page).getByRole('option', { name: first })).toHaveCount(0);
  await expect(dialog(page).getByLabel('Folder', { exact: true })).toHaveValue(folder);
});

test('an artifact stays in its folder when the folders did not come', async ({ page, request }) => {
  const [title, name] = [unique('Slow'), unique('Kept')];
  const id = await add(request, html(title));
  const folder = await makeFolder(request, name);
  await request.patch(`/api/artifacts/${id}`, { data: { folder } });
  await page.route('**/api/overview', (route) => route.abort());
  await page.goto('/');
  await openChange(page, title);
  await expect(dialog(page).getByLabel('Folder', { exact: true })).toHaveValue(folder);
  await dialog(page).getByLabel('Title').fill(`${title}, typed`);
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page)).toBeHidden();

  const after = await (await request.get(`/api/artifacts/${id}`)).json();
  expect(after).toMatchObject({ title: `${title}, typed`, folder: { id: folder } });
});

test('gives a folder another name, removes it, and takes it back with what is in it', async ({
  page,
  request,
  isMobile,
}) => {
  const [name, next, title] = [unique('Garden'), unique('Yard'), unique('Beds')];
  const folder = await makeFolder(request, name);
  const id = await add(request, html(title));
  await request.patch(`/api/artifacts/${id}`, { data: { folder } });
  await page.goto(`/?folder=${folder}`);
  await changeFolder(page, name, isMobile);
  await dialog(page).getByLabel('Name').fill(next);
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveTitle(`${next} · Artifacts`);

  await changeFolder(page, next, isMobile);
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(message(page, `Removed the folder “${next}”`)).toBeVisible();
  await expect(page).toHaveURL('/');
  await page.getByRole('searchbox').fill(title);
  await expect(row(page, title)).not.toContainText(next);

  // Its name is in use by now, so Undo leads to where it can get another one.
  await makeFolder(request, next);
  await message(page, 'Removed the folder').getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'See what was removed' }).click();
  await page.getByRole('button', { name: `Take back: ${next}` }).click();
  await expect(dialog(page).getByText('There is a folder with this name by now')).toBeVisible();
  await dialog(page).getByLabel('Name').fill(name);
  await dialog(page).getByRole('button', { name: 'Take back' }).click();
  await expect(message(page, 'The folder is back')).toBeVisible();
  const { folder: its } = await (await request.get(`/api/artifacts/${id}`)).json();
  expect(its).toEqual({ id: folder, name });
});

test('takes back what was removed, and removes for good after a question', async ({
  page,
  request,
}) => {
  const [back, gone] = [unique('Back'), unique('Gone')];
  const ids = [await add(request, html(back)), await add(request, html(gone))];
  for (const id of ids) await remove(request, id);
  await page.goto('/');
  await page.getByRole('link', { name: /^\d+ removed$/ }).click();
  await expect(page).toHaveTitle('Removed · Artifacts');

  await page.getByRole('button', { name: `Take back: ${back}` }).click();
  await expect(message(page, `“${back}” is back.`)).toBeVisible();
  await expect(heading(page, 'Removed')).toBeFocused();
  await expect(page.getByRole('button', { name: `Take back: ${back}` })).toBeHidden();

  const forGood = page.getByRole('button', { name: `Remove for good: ${gone}` });
  await forGood.press('Enter');
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  await expect(forGood).toBeFocused();
  await forGood.press('Enter');
  await dialog(page).getByRole('button', { name: 'Remove for good' }).click();
  await expect(message(page, 'for good, which gave')).toBeVisible();
  await expect(forGood).toBeHidden();

  expect((await request.get(`/api/artifacts/${ids[0]}`)).status()).toBe(200);
  expect((await remove(request, String(ids[1]))).status()).toBe(404);
});

test('removes for good once, also when the answer gets lost, and Undo then says so once', async ({
  page,
  request,
}) => {
  const title = unique('Lost');
  await add(request, html(title));
  await page.goto('/');
  await openChange(page, title);
  await dialog(page).getByRole('button', { name: 'Remove' }).click();
  await expect(message(page, 'Removed')).toBeVisible();
  await page.getByRole('link', { name: /^\d+ removed$/ }).click();
  await page.getByRole('button', { name: `Remove for good: ${title}` }).click();
  await page.route('**/api/removed/*', async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback();
    await route.fetch();
    return route.abort();
  });
  await dialog(page).getByRole('button', { name: 'Remove for good' }).click();
  await expect(message(page, 'The server did not answer')).toBeVisible();
  await page.unroute('**/api/removed/*');
  await dialog(page).getByRole('button', { name: 'Remove for good' }).click();
  await expect(message(page, 'is gone already')).toBeVisible();
  await expect(dialog(page)).toBeHidden();

  await message(page, 'Removed “').getByRole('button', { name: 'Undo' }).click();
  const refused = message(page, 'It may be gone for good');
  await expect(refused).toBeVisible();
  await expect(refused.getByRole('button', { name: 'Undo' })).toBeHidden();
});

test('what another tab took back is not removed for good', async ({ page, request }) => {
  const title = unique('Taken back');
  const id = await add(request, html(title));
  await remove(request, id);
  await page.goto('/removed');
  await page.getByRole('button', { name: `Remove for good: ${title}` }).click();
  await request.put(`/api/artifacts/${id}/removed`, { data: { removed: false } });
  await dialog(page).getByRole('button', { name: 'Remove for good' }).click();

  await expect(message(page, 'was taken back, so it stays')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('button', { name: `Remove for good: ${title}` })).toBeHidden();
  expect((await request.get(`/api/artifacts/${id}`)).status()).toBe(200);
});

const LONG = 'A title of one word: Donaudampfschifffahrtselektrizitaetenhauptbetriebswerk';
const states = [
  {
    name: 'the form to change',
    open: async (page: Page) => {
      const title = unique(LONG);
      await add(page.request, html(title));
      await page.goto('/');
      await openChange(page, title);
    },
  },
  {
    name: 'what was removed',
    open: async (page: Page) => {
      const [title, folder] = [unique(LONG), await makeFolder(page.request, unique('Folder'))];
      await remove(page.request, await add(page.request, html(title)));
      await page.request.put(`/api/folders/${folder}/removed`, { data: { removed: true } });
      await page.goto('/removed');
      await expect(page.getByRole('button', { name: `Remove for good: ${title}` })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Folders' })).toBeVisible();
    },
  },
  {
    name: 'the question before it goes for good',
    open: async (page: Page) => {
      const title = unique(LONG);
      await remove(page.request, await add(page.request, html(title)));
      await page.goto('/removed');
      await page.getByRole('button', { name: `Remove for good: ${title}` }).click();
      await expect(dialog(page)).toBeVisible();
    },
  },
];

for (const state of states) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`has no accessibility errors in ${state.name}, ${colorScheme}, and fits in 320 px`, async ({
      page,
    }) => {
      // A dialog that is still appearing is paler.
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 320, height: 640 });
      await state.open(page);

      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations).toEqual([]);
      const overflow = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('dialog[open]')].map(
          (one) => one.scrollWidth - one.clientWidth,
        ),
      );
      expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
    });
  }
}

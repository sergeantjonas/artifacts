import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { add } from './adding.ts';

// Against the server of the image, which every test shares. So each name is used once.
const unique = (words: string) => `${words} ${crypto.randomUUID().slice(0, 8)}`;
const html = (title: string, text = title) =>
  `<!doctype html><title>${title}</title><p>${text}</p>`;
const message = (page: Page, text: string) =>
  page.getByRole('listitem').filter({ hasText: text }).last();
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Versions' });
const inFrame = (page: Page, text: string) =>
  page.frameLocator('iframe').getByText(text, { exact: true });

/** An artifact with a version for each text. */
async function addAll(request: APIRequestContext, title: string, ...texts: string[]) {
  const id = crypto.randomUUID();
  for (const text of texts) await add(request, html(title, text), id);
  return id;
}

test('looks at an older version, and goes back to it', async ({ page, request }) => {
  const title = unique('Tides');
  const id = await addAll(request, title, 'one', 'two', 'three');
  await page.goto(`/a/${id}`);
  await expect(inFrame(page, 'three')).toBeVisible();
  await page.getByRole('button', { name: 'Version 3' }).click();
  await expect(panel(page).getByRole('link')).toHaveText([/^3New version/, /^2New/, /^1First/]);
  await expect(panel(page).getByRole('link', { name: /^3/ })).toHaveAttribute('aria-current');

  await panel(page).getByRole('link', { name: /^2/ }).click();
  await expect(inFrame(page, 'two')).toBeVisible();
  await expect(page.getByText(/^Version 2, of .*\. The newest is 3\.$/)).toBeVisible();
  await panel(page).getByRole('link', { name: /^1/ }).click();
  await expect(inFrame(page, 'one')).toBeVisible();
  // One step back, also after two older versions.
  await page.goBack();
  await expect(inFrame(page, 'three')).toBeVisible();

  await panel(page).getByRole('link', { name: /^1/ }).click();
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await expect(message(page, 'Version 1 shows again, as version 4.')).toBeVisible();
  await expect(heading(page, title)).toBeFocused();
  await expect(page).toHaveURL(`/a/${id}`);
  await expect(inFrame(page, 'one')).toBeVisible();
  await expect(panel(page).getByRole('link').first()).toHaveText(/^4Back to version 1/);
  await expect(page.getByText('came in')).toBeHidden();

  await panel(page).getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('button', { name: 'Version 4' })).toBeFocused();
});

test('says so when the older version is the same page as the newest', async ({ page, request }) => {
  const id = await addAll(request, unique('Same'), 'one', 'two', 'one');
  await page.goto(`/a/${id}?version=1`);
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await expect(message(page, 'the same page as the one that shows')).toBeVisible();
  await expect(page).toHaveURL(`/a/${id}`);
});

test('an address can name a version, also one that is not there', async ({ page, request }) => {
  const id = await addAll(request, unique('Address'), 'one', 'two');
  await page.goto(`/api/artifacts/${id}/versions/1/page`);
  await expect(page).toHaveURL(`/a/${id}?version=1`);
  await expect(inFrame(page, 'one')).toBeVisible();
  await page.getByRole('button', { name: 'Show the newest' }).click();
  await expect(inFrame(page, 'two')).toBeVisible();

  // The newest one by its number is no older version.
  await page.goto(`/a/${id}?version=2`);
  await expect(inFrame(page, 'two')).toBeVisible();
  await expect(page).toHaveURL(`/a/${id}`);
  await expect(page.getByRole('button', { name: 'Go back to this one' })).toBeHidden();
  await page.goto(`/a/${id}?version=7`);
  await expect(page.getByText('Version 7 is not there.')).toBeVisible();
  await page.getByRole('button', { name: 'Show the newest' }).click();
  await expect(inFrame(page, 'two')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.goto(`/a/${id}?version=broken`);
  await expect(inFrame(page, 'two')).toBeVisible();
});

test('a version that comes in elsewhere waits for a click', async ({ page, request }) => {
  const title = unique('Elsewhere');
  const id = await addAll(request, title, 'one');
  await page.goto(`/a/${id}`);
  await expect(inFrame(page, 'one')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Version 1' })).toBeVisible();
  await add(request, html(title, 'two'), id);
  // Coming back to the tab asks again, once the answer is old.
  await page.clock.install();
  await page.clock.fastForward(120_000);
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  );

  await expect(page.getByText('Version 2 came in.')).toBeVisible();
  await expect(inFrame(page, 'one')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Version 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Show it' }).click();
  await expect(inFrame(page, 'two')).toBeVisible();
  await expect(page.getByText('came in')).toBeHidden();
  await expect(heading(page, title)).toBeFocused();
});

test('opens at the newest one when the answer from before is old', async ({ page, request }) => {
  const title = unique('Reopened');
  const id = await addAll(request, title, 'one');
  await page.clock.install();
  await page.goto(`/a/${id}`);
  await expect(page.getByRole('button', { name: 'Version 1' })).toBeVisible();
  await page.getByRole('link', { name: 'All' }).click();
  await page.getByRole('searchbox').fill(title);
  const link = page.getByRole('link', { name: title });
  await expect(link).toBeVisible();
  await add(request, html(title, 'two'), id);
  await page.clock.fastForward(120_000);
  // Without the mouse on it first, which would ask again already.
  await link.evaluate((one: HTMLElement) => one.click());

  await expect(page.getByRole('button', { name: 'Version 2' })).toBeVisible();
  await expect(inFrame(page, 'two')).toBeVisible();
  await expect(page.getByText('came in')).toBeHidden();
});

test('fills the frame once, and again only for another version', async ({ page, request }) => {
  const id = await addAll(request, unique('Once'), 'one', 'two');
  const asked: string[] = [];
  page.on('request', (one) => {
    if (one.url().endsWith('/page')) asked.push(one.url().slice(one.url().indexOf(id) + 37));
  });
  await page.goto(`/a/${id}?version=2`);
  await expect(page).toHaveURL(`/a/${id}`);
  await page.getByRole('button', { name: 'Version 2' }).click();
  await panel(page).getByRole('link', { name: /^1/ }).click();
  await expect(inFrame(page, 'one')).toBeVisible();
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await expect(page.getByRole('button', { name: 'Version 3' })).toBeVisible();
  await expect(inFrame(page, 'one')).toBeVisible();
  expect(asked).toEqual(['versions/2/page', 'versions/1/page', 'versions/3/page']);
});

test('refuses to go back over a version that came in, and shows which', async ({
  page,
  request,
}) => {
  const title = unique('Meanwhile');
  const id = await addAll(request, title, 'one', 'two');
  await page.goto(`/a/${id}?version=1`);
  const back = page.getByRole('button', { name: 'Go back to this one' });
  await expect(back).toBeVisible();
  await add(request, html(title, 'three'), id);
  await back.click();
  await expect(message(page, 'Version 3 came in meanwhile')).toBeVisible();
  await expect(page.getByText('The newest is 3.')).toBeVisible();
});

test('leaving while it goes back stays where someone went', async ({ page, request }) => {
  const id = await addAll(request, unique('Left'), 'one', 'two');
  await page.goto(`/a/${id}?version=1`);
  let answer = () => {};
  await page.route('**/shown', async (route) => {
    await new Promise<void>((go) => {
      answer = go;
    });
    return route.continue();
  });
  await page.getByRole('button', { name: 'Go back to this one' }).click();
  await page.getByRole('link', { name: 'All' }).click();
  await expect(heading(page, 'Artifacts')).toBeVisible();
  answer();
  await expect(message(page, 'Version 1 shows again')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL('/');
});

test('the bar leads to the folder, changes the title, and removes', async ({ page, request }) => {
  const [title, name] = [unique('Bar'), unique('Shelf')];
  const [id, folder] = [await addAll(request, title, 'one'), crypto.randomUUID()];
  await request.put(`/api/folders/${folder}`, { data: { name } });
  await request.patch(`/api/artifacts/${id}`, { data: { folder } });
  await page.goto(`/a/${id}`);
  const more = page.getByRole('button', { name: 'Change the title or the folder' });
  // By the keyboard, because Safari gives a button no focus at a click.
  await more.press('Enter');
  await page.getByRole('dialog').getByLabel('Title').fill(`${title}, typed`);
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(heading(page, `${title}, typed`)).toBeVisible();
  await expect(more).toBeFocused();
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(`/?folder=${folder}`);

  await page.getByRole('link', { name: title }).click();
  await more.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(message(page, 'Removed “')).toBeVisible();
  await expect(page).toHaveURL('/');
});

test('takes a new version in the panel, whatever its title', async ({ page, request }) => {
  const title = unique('Plain');
  const id = await addAll(request, title, 'one', 'two');
  await page.goto(`/a/${id}?version=1`);
  await page.getByRole('button', { name: 'Version 1' }).click();
  await panel(page).getByRole('button', { name: 'New version' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a new version' });
  await expect(dialog.getByText(`the newest version of “${title}”`)).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add it on its own' })).toBeHidden();
  const file = (text: string) => ({
    name: 'page.html',
    mimeType: 'text/html',
    buffer: Buffer.from(html(`${title}, better`, text)),
  });
  await dialog.locator('input[type=file]').setInputFiles(file('three'));
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(message(page, `“${title}, better” has a new version.`)).toBeVisible();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(`/a/${id}`);
  await expect(inFrame(page, 'three')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Version 3' })).toBeVisible();
  await expect(page.getByText('came in')).toBeHidden();

  // By the keyboard, because Safari gives a button no focus at a click.
  const start = panel(page).getByRole('button', { name: 'New version' });
  await start.press('Enter');
  await dialog.locator('input[type=file]').setInputFiles(file('three'));
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(message(page, 'showed this file already')).toBeVisible();
  await expect(start).toBeFocused();
  await start.press('Enter');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(start).toBeFocused();
});

test('takes a file that is dropped, and says when the artifact was gone', async ({
  page,
  request,
}) => {
  const title = unique('Dropped');
  const id = await addAll(request, title, 'one', 'two');
  await page.goto(`/a/${id}`);
  await page.getByRole('button', { name: 'Version 2' }).click();
  await panel(page).getByRole('button', { name: 'New version' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a new version' });
  await expect(dialog).toBeVisible();
  await page.evaluate(
    (text) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([text], 'dropped.html', { type: 'text/html' }));
      document
        .querySelector('dialog[open]')
        ?.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    },
    html(title, 'three'),
  );
  await expect(dialog.getByText('dropped.html')).toBeVisible();
  const send = dialog.getByRole('button', { name: 'Add', exact: true });
  await expect(send).toBeFocused();

  await request.put(`/api/artifacts/${id}/removed`, { data: { removed: true } });
  await request.delete(`/api/removed/${id}`);
  await send.click();
  await expect(message(page, 'was gone for good, so this is a new one')).toBeVisible();
  await expect(inFrame(page, 'three')).toBeVisible();
});

test('removes a version for good after a question, but not what shows', async ({
  page,
  request,
}) => {
  const [title, old] = [unique('Room'), unique('old')];
  const id = await addAll(request, title, old, 'two', old, 'two');
  await page.goto(`/a/${id}?version=2`);
  await page.getByRole('button', { name: 'Version 2' }).click();
  await expect(panel(page).getByText('It stays, because this page still shows')).toBeVisible();
  await panel(page).getByRole('link', { name: /^1/ }).click();
  const forGood = panel(page).getByRole('button', { name: 'Remove for good' });
  await forGood.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByText(/gives \d+ B of room\. 1 other version has the same page/),
  ).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(forGood).toBeFocused();
  await forGood.press('Enter');
  await dialog.getByRole('button', { name: 'Remove for good' }).click();

  await expect(message(page, 'Removed version 1 for good, which gave')).toBeVisible();
  await expect(heading(page, title)).toBeFocused();
  await expect(panel(page).getByRole('link')).toHaveText([/^4/, /^2/]);
  await expect(page).toHaveURL(`/a/${id}`);
  await expect(inFrame(page, 'two')).toBeVisible();
});

const LONG = 'A title of one word: Donaudampfschifffahrtselektrizitaetenhauptbetriebswerk';
const states = [
  {
    name: 'an older version with the panel',
    open: async (page: Page) => {
      const id = await addAll(page.request, unique(LONG), 'one', 'two', 'three');
      await page.request.put(`/api/artifacts/${id}/shown`, { data: { version: 1, newest: 3 } });
      await page.goto(`/a/${id}?version=2`);
      await page.getByRole('button', { name: 'Version 2' }).click();
      await expect(panel(page).getByRole('link')).toHaveCount(4);
      await expect(page.getByRole('button', { name: 'Go back to this one' })).toBeVisible();
    },
  },
  {
    name: 'the question before a version goes',
    open: async (page: Page) => {
      const id = await addAll(page.request, unique(LONG), unique('one'), 'two');
      await page.goto(`/a/${id}?version=1`);
      await page.getByRole('button', { name: 'Version 1' }).click();
      await panel(page).getByRole('button', { name: 'Remove for good' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'the form for a new version',
    open: async (page: Page) => {
      await page.goto(`/a/${await addAll(page.request, unique(LONG), 'one')}`);
      await page.getByRole('button', { name: 'Version 1' }).click();
      await panel(page).getByRole('button', { name: 'New version' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'a version that is not there',
    open: async (page: Page) => {
      await page.goto(`/a/${await addAll(page.request, unique(LONG), 'one')}?version=4`);
      await expect(page.getByText('Version 4 is not there.')).toBeVisible();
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
      for (const width of [undefined, 320]) {
        if (width) await page.setViewportSize({ width, height: 640 });
        await state.open(page);
        const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
        expect(violations).toEqual([]);
        const overflow = await page.evaluate(() =>
          [document.documentElement, ...document.querySelectorAll('aside, dialog[open]')].map(
            (one) => one.scrollWidth - one.clientWidth,
          ),
        );
        expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
      }
    });
  }
}

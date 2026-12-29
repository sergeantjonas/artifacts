import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { add } from './adding.ts';

// Against the server of the image, which every test shares. So each title is used once.
const unique = (words: string) => `${words} ${crypto.randomUUID().slice(0, 8)}`;
const html = (title: string, more = '') => `<!doctype html><title>${title}</title><p>${more}`;
const fileOf = (title: string, more = '') => ({
  name: 'page.html',
  mimeType: 'text/html',
  buffer: Buffer.from(html(title, more)),
});

const dialog = (page: Page) => page.getByRole('dialog');
const message = (page: Page, text: string) =>
  page.getByRole('listitem').filter({ hasText: text }).last();
const row = (page: Page, title: string) => page.getByRole('link', { name: title });

/** Drops files anywhere on the page, as from the desktop. */
async function drop(page: Page, files: { name: string; text: string }[]): Promise<void> {
  await page.evaluate(async (files) => {
    const dataTransfer = new DataTransfer();
    for (const { name, text } of files) dataTransfer.items.add(new File([text], name));
    const say = (type: string) =>
      (document.querySelector('dialog[open]') ?? document.body).dispatchEvent(
        new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }),
      );
    // Nobody can drop something before the page listens, and it then stops the browser.
    while (say('dragover')) await new Promise((later) => setTimeout(later, 20));
    say('drop');
  }, files);
}

test('adds a file with the title that is in it, and gives the focus back', async ({ page }) => {
  const title = unique('Tides');
  await page.goto('/');
  // By keyboard, because a click in Safari focuses no button.
  await page.getByRole('button', { name: 'Add', exact: true }).press('Enter');
  await page.getByLabel('Choose a file').setInputFiles(fileOf(title));
  await expect(dialog(page).getByLabel('Title')).toHaveValue(title);
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();

  await expect(message(page, `Added “${title}”.`)).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(row(page, title)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeFocused();
});

test('adds a dropped file to a new folder, with a title that was typed', async ({ page }) => {
  const [title, folder] = [unique('Typed'), unique('Folder')];
  await page.goto('/');
  await drop(page, [{ name: 'dropped.html', text: html('In the file') }]);
  const form = dialog(page);
  await expect(form.getByText('dropped.html')).toBeVisible();
  await expect(form.getByLabel('Title')).toHaveValue('In the file');
  await expect(form.getByLabel('Title')).toBeFocused();
  await form.getByLabel('Title').fill(title);
  // Another file leaves the typed title alone.
  await drop(page, [{ name: 'second.html', text: html('In the second') }]);
  await expect(form.getByText('second.html')).toBeVisible();
  await expect(form.getByLabel('Title')).toHaveValue(title);

  await form.getByLabel('Folder', { exact: true }).selectOption({ label: 'New folder…' });
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(form.getByText('Give it a name.')).toBeVisible();
  await form.getByLabel('Name of the new folder').fill(folder);
  await form.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(message(page, `Added “${title}”.`)).toBeVisible();
  await expect(row(page, title)).toContainText(folder);
});

test('makes a file the new version of an artifact with the same title', async ({
  page,
  request,
}) => {
  const title = unique('Loans');
  const id = await add(request, html(title));
  await page.goto('/');
  await drop(page, [{ name: 'loans.html', text: html(title, 'better') }]);
  await dialog(page).getByRole('button', { name: 'Make this its new version' }).press('Enter');
  await expect(dialog(page).getByRole('button', { name: 'Add it on its own' })).toBeFocused();
  await expect(dialog(page).getByText('The older ones stay')).toBeVisible();
  await expect(dialog(page).getByLabel('Title')).toBeHidden();
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();

  await expect(message(page, 'has a new version')).toBeVisible();
  await expect(row(page, title)).toHaveCount(1);
  await expect(row(page, title)).toContainText('2 versions');
  expect((await (await request.get(`/api/artifacts/${id}`)).json()).versions).toBe(2);
});

test('a title that was typed to find an artifact does not change that one', async ({
  page,
  request,
}) => {
  const title = unique('Orbits');
  const id = await add(request, html(title));
  await page.goto('/');
  await drop(page, [{ name: 'orbits.html', text: html(title, 'better') }]);
  await dialog(page).getByLabel('Title').fill(title.toUpperCase());
  await dialog(page).getByRole('button', { name: 'Make this its new version' }).click();
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(message(page, `“${title}” has a new version`)).toBeVisible();

  // Its title is still that of its file.
  const data = html(`${title}, next`);
  await request.put(`/api/artifacts/${id}/file`, {
    headers: { 'content-type': 'text/html' },
    data,
  });
  const { title: next, versions } = await (await request.get(`/api/artifacts/${id}`)).json();
  expect([next, versions]).toEqual([`${title}, next`, 3]);
});

test('Cancel stops what is being sent, and a file dropped meanwhile is refused', async ({
  page,
}) => {
  // Not every engine shows such a request to a test.
  await page.addInitScript(() => {
    const reports: string[] = [];
    Object.assign(window, { reports });
    const send = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (address, body) => {
      reports.push(String(address));
      return send(address, body);
    };
  });
  await page.goto('/');
  await page.route('**/file', () => {});
  await drop(page, [{ name: 'first.html', text: html(unique('First')) }]);
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog(page).getByRole('button', { name: 'Adding…' })).toBeVisible();
  await expect(dialog(page).getByLabel('Title')).not.toBeEditable();
  await expect(dialog(page).getByLabel('Folder', { exact: true })).toHaveAttribute('inert');
  await drop(page, [{ name: 'second.html', text: html('Second') }]);
  await expect(message(page, 'Drop it again')).toBeVisible();
  await expect(dialog(page).getByText('first.html')).toBeVisible();

  const failed = page.waitForEvent('requestfailed');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await failed;
  await expect(dialog(page)).toBeHidden();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => Reflect.get(window, 'reports'))).toEqual([]);
});

test('takes the same file again once it is repaired', async ({ page }) => {
  await page.goto('/');
  await drop(page, [{ name: 'page.html', text: 'only words' }]);
  await expect(dialog(page).getByText('This is not an HTML page')).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await dialog(page).getByText('Another file').click();
  await (await chooser).setFiles(fileOf('Repaired'));
  await expect(dialog(page).getByText('This is not an HTML page')).toBeHidden();
  await expect(dialog(page).getByLabel('Title')).toHaveValue('Repaired');
});

test('asks before the name of a new folder is thrown away', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog(page).getByLabel('Folder', { exact: true }).selectOption('new');
  await dialog(page).getByLabel('Name of the new folder').fill('Typed');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Keep it' })).toBeVisible();
});

test('says at once what is wrong with a file, and sends nothing', async ({ page }) => {
  let sent = 0;
  page.on('request', (request) => {
    if (request.method() === 'PUT') sent += 1;
  });
  await page.goto('/');
  await drop(page, [{ name: 'notes.html', text: 'only words' }]);
  await expect(dialog(page).getByText('This is not an HTML page')).toBeVisible();
  await dialog(page).getByLabel('Title').fill('A title');
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
  await drop(page, [{ name: 'large.html', text: html('Large').padEnd(5_000_001) }]);
  await expect(dialog(page).getByText('larger than 5 MB')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
  await drop(page, [
    { name: 'a.html', text: html('A') },
    { name: 'b.html', text: html('B') },
  ]);
  await expect(message(page, 'one file at a time')).toBeVisible();
  await expect(dialog(page).getByText('large.html')).toBeVisible();
  expect(sent).toBe(0);
});

test('keeps everything when no answer comes, and adds it once when it is sent again', async ({
  page,
  request,
}) => {
  const title = unique('Lost');
  await page.goto('/');
  await page.route('**/file', async (route) => {
    // It arrives, and only the answer gets lost.
    await route.fetch();
    await route.abort();
  });
  // It looks for the title before it is sent, and again after the failure.
  const lookUp = () => page.waitForResponse((response) => response.url().includes('?title='));
  const before = lookUp();
  await drop(page, [{ name: 'lost.html', text: html(title) }]);
  await before;
  const after = lookUp();
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog(page).getByRole('alert').filter({ hasText: 'not' })).toContainText(
    'Nothing here is lost',
  );
  await page.unroute('**/file');
  await after;
  // The one that is there already is this one, and no other with the same title.
  await expect(dialog(page).getByText('There is one with this title')).toBeHidden();
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();

  await expect(message(page, `Added “${title}”.`)).toBeVisible();
  const { items } = await (
    await request.get(`/api/artifacts?title=${encodeURIComponent(title)}`)
  ).json();
  expect(items).toHaveLength(1);
  expect(items[0].versions).toBe(1);
});

test('asks before a typed title is thrown away, and not without one', async ({ page }) => {
  await page.goto('/');
  await drop(page, [{ name: 'page.html', text: html('From the file') }]);
  await expect(dialog(page).getByLabel('Title')).toHaveValue('From the file');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog(page)).toBeHidden();

  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await dialog(page).getByLabel('Title').fill('Typed');
  await dialog(page).getByRole('button', { name: 'Cancel' }).focus();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog(page).getByLabel('Title')).toHaveValue('Typed');
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Throw it away' }).click();
  await expect(dialog(page)).toBeHidden();
});

test('makes a folder from the list, opens it, and adds to it', async ({ page, isMobile }) => {
  const [name, title] = [unique('Garden'), unique('Beds')];
  await page.goto('/');
  const make = async () => {
    if (isMobile) await page.getByLabel('Folder', { exact: true }).selectOption('new');
    else await page.getByRole('button', { name: 'New folder…' }).click();
    await dialog(page).getByLabel('Name').fill(name);
    await dialog(page).getByRole('button', { name: 'Make it' }).click();
  };
  await make();
  await expect(page).toHaveTitle(`${name} · Artifacts`);
  await expect(page.getByText('Nothing in here yet.')).toBeVisible();
  await make();
  await expect(dialog(page).getByText('a folder with this name already')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Cancel' }).click();

  await drop(page, [{ name: 'beds.html', text: html(title) }]);
  await expect(dialog(page).getByLabel('Title')).toHaveValue(title);
  await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
  await expect(row(page, title)).toBeVisible();
});

const states = [
  {
    name: 'the empty form',
    open: async (page: Page) => {
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await dialog(page).getByRole('button', { name: 'Add', exact: true }).click();
      await expect(dialog(page).getByText('Choose a file.')).toBeVisible();
    },
  },
  {
    name: 'the form for a new version',
    open: async (page: Page) => {
      const title = unique('A title of one word: Donaudampfschifffahrtsgesellschaft');
      await add(page.request, html(title));
      await drop(page, [{ name: `${'long-name-'.repeat(9)}.html`, text: html(title) }]);
      await expect(dialog(page).getByText('There is one with this title')).toBeVisible();
      await dialog(page).getByRole('button', { name: 'Make this its new version' }).click();
    },
  },
  {
    name: 'the form with a new folder',
    open: async (page: Page) => {
      await drop(page, [{ name: 'page.html', text: html('Page') }]);
      await dialog(page)
        .getByLabel('Folder', { exact: true })
        .selectOption({ label: 'New folder…' });
      await expect(dialog(page).getByLabel('Name of the new folder')).toBeVisible();
    },
  },
  {
    name: 'a file above the page',
    open: async (page: Page) => {
      await page.evaluate(() => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['x'], 'x.html'));
        const over = () =>
          document.body.dispatchEvent(new DragEvent('dragover', { dataTransfer, bubbles: true }));
        over();
        setInterval(over, 200);
      });
      await expect(page.getByText('Drop the page to add it')).toBeVisible();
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
      await page.goto('/');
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

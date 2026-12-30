import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { checkLook } from '@vyoh/ui/test';
import { SANDBOX } from '../src/contract/sandbox.ts';
import { add } from './adding.ts';

const LEARNING = { id: crypto.randomUUID(), name: 'Learning' };
const HOME = { id: crypto.randomUUID(), name: 'Home' };

const artifact = (title: string, changedAt: string, more = {}) => ({
  id: crypto.randomUUID(),
  title,
  size: 48_200,
  version: 1,
  versions: 1,
  folder: null as typeof LEARNING | null,
  createdAt: '2026-10-01T10:00:00Z',
  changedAt,
  ...more,
});
const PAGES = {
  first: {
    items: [
      artifact('Orbits of the inner planets', '2026-12-28T10:00:00Z', {
        folder: LEARNING,
        versions: 12,
      }),
      // It is 1 December in Brussels by then.
      artifact('Loan calculator', '2026-11-30T23:30:00Z', { folder: HOME }),
      artifact('A title of one word: Donaudampfschifffahrtsgesellschaft', '2026-11-30T09:00:00Z'),
    ],
    next: 'more',
  },
  second: {
    items: [artifact('Tides', '2026-11-02T10:00:00Z', { folder: LEARNING })],
    next: null,
  },
};
const OVERVIEW = {
  folders: [
    { ...HOME, artifacts: 1 },
    { ...LEARNING, artifacts: 2 },
  ],
  artifacts: 4,
  inNoFolder: 1,
  used: 420_000,
  removed: 0,
};

/** Answers the list with artifacts of fixed days, because the image adds them today. */
async function fillList(page: Page, overview = OVERVIEW): Promise<void> {
  await page.route('**/api/overview', (route) => route.fulfill({ json: overview }));
  await page.route(/\/api\/artifacts(\?|$)/, (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const [folder, q] = [asked.get('folder'), asked.get('q')?.toLowerCase()];
    if (!folder && !q) {
      return route.fulfill({ json: asked.has('after') ? PAGES.second : PAGES.first });
    }
    const items = [...PAGES.first.items, ...PAGES.second.items].filter(
      (one) =>
        (!folder || (one.folder?.id ?? 'none') === folder) &&
        (!q || one.title.toLowerCase().includes(q)),
    );
    return route.fulfill({ json: { items, next: null } });
  });
}

const titles = (page: Page, month: string) =>
  page.getByRole('region', { name: month }).getByRole('link');

/** Opens a folder as this window lets someone do it. */
async function openFolder(page: Page, name: string): Promise<void> {
  const choice = page.getByRole('combobox', { name: 'Folder' });
  const links = page.getByRole('navigation', { name: 'Folders' });
  await expect(choice.or(links)).toBeVisible();
  if (await links.isVisible()) return links.getByRole('link', { name }).click();
  const option = choice.getByRole('option', { name });
  await choice.selectOption(await option.getAttribute('value'));
}

/**
 * Makes the page throw while React draws the list, until `mended` is set. No answer of the
 * server does that, because one that breaks the contract never gets there.
 */
async function breakPage(page: Page): Promise<void> {
  await fillList(page);
  await page.addInitScript(() => {
    const { groupBy } = Map;
    Map.groupBy = (items, keyOf) => {
      if ('mended' in window) return groupBy.call(Map, items, keyOf as never) as never;
      throw new Error('broken on purpose');
    };
  });
}

const TITLE = 'Tides, explained with sliders';
const PAGE = `<!doctype html><html lang="en"><title>${TITLE}</title><h1>Tides</h1>
<p id="kept"></p><script>
  localStorage.setItem('level', 'high');
  document.querySelector('#kept').textContent = 'The water is ' + localStorage.getItem('level');
</script></html>`;

const states = [
  {
    name: 'the list',
    open: async (page: Page) => {
      await fillList(page);
      await page.goto('/');
      await expect(titles(page, 'December 2026')).toHaveCount(2);
    },
  },
  {
    name: 'a search without results in a nearly full app',
    open: async (page: Page) => {
      await fillList(page, { ...OVERVIEW, used: 299_000_000 });
      await page.goto('/?q=Donaudampfschifffahrtselektrizitaetenhauptbetriebswerk');
      await expect(page.getByText('Nothing with')).toBeVisible();
      await expect(page.getByText('nearly full')).toBeVisible();
    },
  },
  {
    name: 'an empty list',
    open: async (page: Page) => {
      await page.route('**/api/artifacts', (route) =>
        route.fulfill({ json: { items: [], next: null } }),
      );
      await page.goto('/');
      await expect(page.getByText('Nothing here yet')).toBeVisible();
    },
  },
  {
    name: 'the list with an error',
    open: async (page: Page) => {
      await page.route('**/api/artifacts', (route) => route.fulfill({ status: 500 }));
      await page.goto('/');
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'an artifact',
    open: async (page: Page) => {
      await page.goto(`/a/${await add(page.request, PAGE)}`);
      await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
      await expect(page.frameLocator('iframe').getByText('Tides')).toBeVisible();
    },
  },
  {
    name: 'an artifact with an error',
    open: async (page: Page) => {
      await page.route('**/api/artifacts/*', (route) => route.fulfill({ status: 500 }));
      await page.goto(`/a/${crypto.randomUUID()}`);
      await expect(page.getByRole('alert')).toBeVisible();
    },
  },
  {
    name: 'a page that breaks',
    open: async (page: Page) => {
      await breakPage(page);
      await page.goto('/');
      await expect(page.getByRole('heading', { name: 'does not work' })).toBeVisible();
    },
  },
  {
    name: 'an artifact that is not there',
    open: async (page: Page) => {
      await page.goto(`/a/${crypto.randomUUID()}`);
      await expect(page.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
    },
  },
];

test('lists the artifacts under the month in which they changed', async ({ page }) => {
  await fillList(page);
  await page.goto('/');

  await expect(titles(page, 'December 2026')).toHaveText([
    /^Orbits.*Learning.*12 versions.*28 Dec$/,
    /^Loan.*Home.*1 Dec$/,
  ]);
  await expect(titles(page, 'November 2026')).toHaveText([/^A title.*30 Nov$/]);

  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(titles(page, 'November 2026')).toHaveText([/^A title/, /^Tides.*2 Nov$/]);
  await expect(page.getByRole('button', { name: 'Show more' })).toBeHidden();
  await expect(page.getByText('0.5 of 300 MB')).toBeVisible();
  await expect(page.getByText('nearly full')).toBeHidden();
});

test('opens a folder, looks in its titles, and goes back step by step', async ({ page }) => {
  await fillList(page);
  await page.goto('/');
  await openFolder(page, 'Learning');
  await expect(page).toHaveTitle('Learning · Artifacts');
  await expect(titles(page, 'December 2026')).toHaveText([/^Orbits/]);

  const search = page.getByRole('searchbox', { name: 'Search in Learning' });
  await search.pressSequentially('tid', { delay: 30 });
  await expect(titles(page, 'December 2026')).toHaveCount(0);
  await expect(titles(page, 'November 2026')).toHaveText([/^Tides/]);
  await expect(page.getByText('1 found')).toBeAttached();
  await expect(search).toBeFocused();
  // The address holds both, so a reload shows the same.
  await page.reload();
  await expect(search).toHaveValue('tid');
  await expect(titles(page, 'November 2026')).toHaveText([/^Tides/]);

  await search.fill('nothing like it');
  await expect(page.getByText('Nothing with “nothing like it” in its title.')).toBeVisible();

  await page.goBack();
  await expect(search).toHaveValue('');
  await expect(titles(page, 'December 2026')).toHaveText([/^Orbits/]);
  await page.goBack();
  await expect(titles(page, 'December 2026')).toHaveCount(2);
});

test('clears a search in one step of the history', async ({ page }) => {
  await fillList(page);
  await page.goto('/nothing-here');
  await page.getByRole('link', { name: 'Back to the start' }).click();
  const search = page.getByRole('searchbox');
  for (const words of ['loan', '', 'tides']) {
    await search.fill(words);
    await expect(page).toHaveURL(words ? `/?q=${words}` : '/');
  }
  await page.goBack();
  await expect(page).toHaveURL('/');
  await page.goBack();
  await expect(page).toHaveURL('/nothing-here');
});

test('looks at once when someone leaves the field', async ({ page }) => {
  await fillList(page);
  await page.clock.install({ time: new Date('2026-12-28T12:00:00Z') });
  await page.goto('/');
  await expect(titles(page, 'December 2026')).toHaveCount(2);
  await page.clock.pauseAt(new Date('2026-12-28T13:00:00Z'));
  const search = page.getByRole('searchbox');
  await search.fill('loan');
  await expect(page).toHaveURL('/');
  await search.blur();
  await expect(page).toHaveURL('/?q=loan');
});

test('asks for the folders again when they did not come', async ({ page }) => {
  await fillList(page);
  let failing = true;
  await page.route('**/api/overview', (route) =>
    failing ? route.fulfill({ status: 500 }) : route.fallback(),
  );
  await page.goto('/');
  const again = page.getByRole('button', { name: 'Ask for the folders' });
  await expect(titles(page, 'December 2026')).toHaveCount(2);
  await again.press('Enter');
  await expect(again).toBeDisabled();
  await expect(again).toBeEnabled();
  await expect(again).toBeFocused();

  failing = false;
  await again.press('Enter');
  await expect(page.getByText('0.5 of 300 MB')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Artifacts' })).toBeFocused();
});

test('says that a folder in an old address is gone, and shows a list for a broken one', async ({
  page,
}) => {
  await fillList(page);
  await page.goto(`/?folder=${crypto.randomUUID()}`);
  await page.getByRole('link', { name: 'Show all artifacts' }).click();
  await expect(titles(page, 'December 2026')).toHaveCount(2);

  await page.goto('/?folder=broken');
  await expect(titles(page, 'December 2026')).toHaveCount(2);
});

test('warns while there is still some room', async ({ page }) => {
  await fillList(page, { ...OVERVIEW, used: 240_100_000 });
  await page.goto('/');
  await expect(page.getByText('241 of 300 MB')).toBeVisible();
  await expect(page.getByText('nearly full')).toBeVisible();
});

test('opens an artifact from the list, and goes back', async ({ page, request }) => {
  await add(request, PAGE);
  await page.goto('/');
  await page.getByRole('link', { name: TITLE }).first().click();

  await expect(page.getByRole('heading', { name: TITLE })).toBeVisible();
  await expect(page).toHaveTitle(TITLE);
  // It runs its script, and has a storage of its own.
  await expect(page.frameLocator('iframe').getByText('The water is high')).toBeVisible();

  await page.getByRole('link', { name: 'All' }).click();
  await expect(page.getByRole('heading', { name: 'Artifacts' })).toBeVisible();
  await expect(page).toHaveTitle('Artifacts');
});

test('holds an artifact in a sandbox, also when the header would be gone', async ({
  page,
  request,
}) => {
  await page.goto(`/a/${await add(request, PAGE)}`);
  const frame = page.locator('iframe');

  await expect(frame).toHaveAttribute('sandbox', SANDBOX);
  await expect(frame).toHaveAttribute('allow', 'clipboard-write *; fullscreen *');
});

test('gives an artifact the whole window under the bar', async ({ page, request }) => {
  await page.goto(`/a/${await add(request, PAGE)}`);
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };

  expect(await page.locator('iframe').boundingBox()).toEqual({
    x: 0,
    y: 48,
    width,
    height: height - 48,
  });
});

test('opens a link of an artifact to elsewhere in a new tab, and one in itself in place', async ({
  page,
  context,
  request,
}) => {
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'elsewhere' }));
  const links = `<a href="https://example.com/page">Out</a> <a href="#below">Down</a>
    <a href="?tab=2">Tab</a>
    <p style="margin-top: 200vh" id="below">Below</p>`;
  await page.goto(`/a/${await add(request, `<!doctype html><title>Links</title>${links}`)}`);
  const frame = page.frameLocator('iframe');

  await frame.getByRole('link', { name: 'Down' }).click();
  await expect(frame.getByText('Below')).toBeInViewport();
  const [opened] = await Promise.all([
    page.waitForEvent('popup'),
    frame.getByRole('link', { name: 'Out' }).click(),
  ]);
  await expect(opened).toHaveURL('https://example.com/page');

  await frame.getByRole('link', { name: 'Tab' }).click();
  await expect.poll(() => page.frames()[1]?.url()).toContain('/page?tab=2');
  await expect(frame.getByRole('link', { name: 'Out' })).toBeAttached();
});

test('goes to the page of the app when an artifact is opened by itself', async ({
  page,
  request,
}) => {
  const id = await add(request, PAGE);
  await page.goto(`/api/artifacts/${id}/page`);

  await expect(page).toHaveURL(`/a/${id}`);
  await expect(page.frameLocator('iframe').getByText('The water is high')).toBeVisible();
});

test('shows an error when the API fails, and the list after a retry', async ({ page }) => {
  let failing = true;
  await page.route('**/api/artifacts', (route) =>
    failing ? route.fulfill({ status: 500 }) : route.fulfill({ json: PAGES.first }),
  );
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('The server did not answer');

  failing = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(titles(page, 'December 2026')).toHaveCount(2);
});

test('tells when an answer breaks the contract, and asks once', async ({ page }) => {
  let asked = 0;
  await page.route('**/api/artifacts/*', (route) => {
    asked += 1;
    return route.fulfill({ json: { unexpected: true } });
  });
  const reported = page.waitForRequest('**/api/page-errors');
  await fillList(page);
  await page.goto('/');
  await page.getByRole('link', { name: 'Loan calculator' }).click();

  await expect(page.getByRole('alert')).toBeVisible();
  await reported;
  expect(asked).toBe(1);
});

test('tells when the page itself breaks, and shows it after a retry', async ({ page }) => {
  await breakPage(page);
  const reported = page.waitForRequest('**/api/page-errors');
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Something went wrong');
  await reported;

  await page.evaluate(() => Object.assign(window, { mended: true }));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(titles(page, 'December 2026')).toHaveCount(2);
});

test('asks for the list once the mouse is on its link, and not again after the click', async ({
  page,
}) => {
  let asked = 0;
  page.on('requestfinished', (request) => {
    if (request.url().endsWith('/api/artifacts')) asked += 1;
  });
  await page.goto('/nothing-here');
  const link = page.getByRole('link', { name: 'Back to the start' });
  await link.hover();
  await expect.poll(() => asked).toBe(1);

  await link.click();
  await expect(page.getByRole('heading', { name: 'Artifacts' })).toBeVisible();
  await page.waitForTimeout(200);
  expect(asked).toBe(1);
});

test('reloads once when a file from before a deploy is gone', async ({ page }) => {
  await page.goto('/');
  const missing = () => window.dispatchEvent(new Event('vite:preloadError'));
  await Promise.all([page.waitForEvent('load'), page.evaluate(missing)]);

  let reloads = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest()) reloads += 1;
  });
  await page.evaluate(missing);
  await page.waitForTimeout(500);
  expect(reloads).toBe(0);
});

test('keeps a choice for dark after a reload, also when the system is light', async ({ page }) => {
  await fillList(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const light = await background();
  const dark = page.getByRole('radio', { name: 'Dark' });
  await dark.check();
  await expect.poll(background).not.toBe(light);
  const chosen = await background();

  await page.reload();
  await expect(dark).toBeChecked();
  expect(await background()).toBe(chosen);
});

test('has a look that everyone can read', async ({ page }) => {
  await page.goto('/');
  expect(await checkLook(page)).toEqual([]);
});

for (const state of states) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`has no accessibility errors in ${state.name}, ${colorScheme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await state.open(page);

      // What is in an artifact is not ours.
      const { violations } = await new AxeBuilder({ page }).exclude('iframe').analyze();
      expect(violations).toEqual([]);
    });
  }

  test(`does not scroll sideways in ${state.name}, also at 320 px`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await state.open(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

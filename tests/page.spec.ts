import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { checkLook } from '@vyoh/ui/test';
import { SANDBOX } from '../src/contract/sandbox.ts';
import { add } from './adding.ts';

const artifact = (title: string, createdAt: string) => ({
  id: crypto.randomUUID(),
  title,
  size: 48_200,
  createdAt,
});
const PAGES = {
  first: {
    items: [
      artifact('Orbits of the inner planets', '2026-12-28T10:00:00Z'),
      // It is 1 December in Brussels by then.
      artifact('Loan calculator', '2026-11-30T23:30:00Z'),
      artifact('A title of one word: Donaudampfschifffahrtsgesellschaft', '2026-11-30T09:00:00Z'),
    ],
    next: 'more',
  },
  second: { items: [artifact('Tides', '2026-11-02T10:00:00Z')], next: null },
};

/** Answers the list with artifacts of fixed days, because the image adds them today. */
async function fillList(page: Page): Promise<void> {
  await page.route('**/api/artifacts?*', (route) => route.fulfill({ json: PAGES.second }));
  await page.route('**/api/artifacts', (route) => route.fulfill({ json: PAGES.first }));
}

const titles = (page: Page, month: string) =>
  page.getByRole('region', { name: month }).getByRole('link');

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

test('lists the artifacts under the month in which they were added', async ({ page }) => {
  await fillList(page);
  await page.goto('/');

  await expect(titles(page, 'December 2026')).toHaveText([/^Orbits.*28 Dec$/, /^Loan.*1 Dec$/]);
  await expect(titles(page, 'November 2026')).toHaveText([/^A title.*30 Nov$/]);

  await page.getByRole('button', { name: 'Show older ones' }).click();
  await expect(titles(page, 'November 2026')).toHaveText([/^A title/, /^Tides.*2 Nov$/]);
  await expect(page.getByRole('button', { name: 'Show older ones' })).toBeHidden();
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
  await expect(page.getByRole('heading', { name: 'Artifacts' })).toBeFocused();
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

  test(`does not scroll sideways in ${state.name}`, async ({ page }) => {
    await state.open(page);

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

import { expect, type Page, test } from '@playwright/test';
import { add } from './adding.ts';

/** Shows what it kept, and does what a test asks of it in the frame. */
const html = (title: string) => `<!doctype html><title>${title}</title><p id="kept"></p><script>
  const show = () => {
    document.querySelector('#kept').textContent = 'kept: ' + JSON.stringify(Object.fromEntries(Object.entries(localStorage).sort()));
  };
  show();
</script>`;
const frame = (page: Page) => page.frameLocator('iframe');
const shows = (page: Page, kept: object) =>
  expect(frame(page).locator('#kept')).toHaveText(`kept: ${JSON.stringify(kept)}`);
const run = (page: Page, script: string) =>
  frame(page)
    .locator('#kept')
    .evaluate((_, code) => {
      // biome-ignore lint/security/noGlobalEval: it runs as the artifact, in its sandbox.
      globalThis.eval(code);
    }, script);
/** What the app has of an artifact, once that is what it should be. */
const has = (page: Page, id: string, kept: object) =>
  expect
    .poll(() =>
      page.evaluate((place) => {
        const items = Object.entries(localStorage).filter(([key]) => key.startsWith(place));
        return Object.fromEntries(items.map(([key, value]) => [key.slice(place.length), value]));
      }, `artifact:${id}:`),
    )
    .toEqual(kept);

test('keeps what an artifact stores, each for itself', async ({ page, request }) => {
  const [id, other] = [await add(request, html('One')), await add(request, html('Other'))];
  await page.goto(`/a/${id}`);
  await shows(page, {});
  await run(page, `localStorage.setItem('level', 7); localStorage.theme = 'dark';`);
  await has(page, id, { level: '7', theme: 'dark' });
  await page.goto(`/a/${other}`);
  await shows(page, {});

  await page.goto(`/a/${id}`);
  await shows(page, { level: '7', theme: 'dark' });
  await run(page, `localStorage.removeItem('level'); sessionStorage.setItem('gone', '1');`);
  await has(page, id, { theme: 'dark' });
  await run(page, 'localStorage.clear();');
  await has(page, id, {});
  await page.reload();
  await shows(page, {});
});

test('an artifact that loads itself again has what it kept', async ({ page, request }) => {
  const id = await add(request, html('Again'));
  await page.goto(`/a/${id}`);
  await shows(page, {});
  await run(page, `localStorage.setItem('a', '1'); location.reload();`);
  await shows(page, { a: '1' });
  await run(page, `localStorage.setItem('b', '2'); location.search = '?next';`);
  await shows(page, { a: '1', b: '2' });
  // Also without a change since the last time.
  await run(page, 'location.reload();');
  await shows(page, { a: '1', b: '2' });
  await run(
    page,
    `addEventListener('beforeunload', () => localStorage.setItem('c', '3')); location.reload();`,
  );
  await shows(page, { a: '1', b: '2', c: '3' });
  // The app has what was stored right before it left, too.
  await run(page, `localStorage.setItem('d', '4');`);
  await has(page, id, { a: '1', b: '2', c: '3', d: '4' });
});

test('an older version sees what is kept, and changes nothing of it', async ({ page, request }) => {
  const id = await add(request, html('Before'));
  await add(request, html('After'), id);
  await page.goto(`/a/${id}`);
  await run(page, `localStorage.setItem('by', 'newest');`);
  await has(page, id, { by: 'newest' });

  await page.getByRole('button', { name: 'Version 2' }).click();
  await page.getByRole('link', { name: /^1/ }).click();
  await expect(page.getByRole('button', { name: 'Version 1' })).toBeVisible();
  await shows(page, { by: 'newest' });
  await run(page, `localStorage.setItem('by', 'older'); show();`);
  await shows(page, { by: 'older' });
  await page.getByRole('button', { name: 'Show the newest' }).click();
  await expect(page.getByRole('button', { name: 'Version 2' })).toBeVisible();
  await shows(page, { by: 'newest' });
});

test('what the newest version stores at its start stays, also when the address names it', async ({
  page,
  request,
}) => {
  const id = await add(
    request,
    html('Start').replace('show();', `localStorage.at = 'start'; show();`),
  );
  let answer = () => {};
  await page.route(`**/api/artifacts/${id}`, async (route) => {
    await new Promise<void>((go) => {
      answer = go;
    });
    return route.continue();
  });
  await page.goto(`/a/${id}?version=1`);
  await shows(page, { at: 'start' });
  await has(page, id, {});
  answer();
  await has(page, id, { at: 'start' });
});

test('two tabs with one artifact keep what the other one stored', async ({
  page,
  context,
  request,
}) => {
  const id = await add(request, html('Tabs'));
  const second = await context.newPage();
  for (const tab of [page, second]) {
    await tab.goto(`/a/${id}`);
    await shows(tab, {});
  }
  await run(page, `localStorage.setItem('first', '1');`);
  await run(second, `localStorage.setItem('second', '2');`);
  await has(page, id, { first: '1', second: '2' });
});

test('an artifact hears that its room is full, and cannot take more', async ({ page, request }) => {
  const id = await add(request, html('Full'));
  await page.goto(`/a/${id}`);
  await shows(page, {});
  // 500,000 is the most, with 50 for its place and 1 for its key.
  await run(
    page,
    `localStorage.setItem('a', 'x'.repeat(499_949));
     try { localStorage.setItem('b', ''); } catch (error) { document.title = error.name; }`,
  );
  await expect.poll(() => page.frames()[1]?.title()).toBe('QuotaExceededError');
  const sizes = () =>
    page.evaluate(
      (place) =>
        Object.entries(localStorage)
          .filter(([key]) => key.startsWith(place))
          .map(([, value]) => value.length),
      `artifact:${id}:`,
    );
  await expect.poll(sizes).toEqual([499_949]);

  // Past the script in front of it, as a hostile one would.
  await run(page, `parent.postMessage({ kept: [['c', 'more']] }, '*');`);
  await expect(page.getByRole('listitem').getByText('no more room in this browser')).toBeVisible();
  expect(await sizes()).toEqual([499_949]);
});

test('only the frame of the app says what an artifact keeps', async ({ page, request }) => {
  const id = await add(request, html('Victim'));
  const attacker = await add(
    request,
    `<!doctype html><title>x</title><button>Open</button><script>
      document.querySelector('button').onclick = () => {
        const opened = window.open('/a/${id}');
        setInterval(() => {
          const message = { kept: [['secret', 'taken over']] };
          opened.postMessage(message, '*');
          if (opened.length > 0) {
            opened[0].postMessage(message, '*');
            try { opened[0].location = '/api/artifacts/${id}/page?led'; } catch {}
          }
          document.title = 'sent ' + opened.length;
        }, 50);
      };</script>`,
  );
  await page.goto(`/a/${attacker}`);
  const [victim] = await Promise.all([
    page.waitForEvent('popup'),
    frame(page).getByRole('button').click(),
  ]);
  await shows(victim, {});
  await expect.poll(() => page.frames()[1]?.title()).toBe('sent 1');
  await victim.waitForTimeout(500);
  await has(victim, id, {});
  expect(victim.frames()[1]?.url()).not.toContain('led');
  // The same message counts when it comes from the artifact itself.
  await run(victim, `parent.postMessage({ kept: [['secret', 'its own']] }, '*');`);
  await has(victim, id, { secret: 'its own' });
});

test('what an artifact kept goes along when it goes for good', async ({ page, request }) => {
  const title = `Forgotten ${crypto.randomUUID().slice(0, 8)}`;
  const id = await add(request, html(title));
  await page.goto(`/a/${id}`);
  await run(page, `localStorage.setItem('level', '7');`);
  await has(page, id, { level: '7' });
  await request.put(`/api/artifacts/${id}/removed`, { data: { removed: true } });
  await page.goto('/removed');
  await page.getByRole('button', { name: `Remove for good: ${title}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove for good' }).click();
  await has(page, id, {});
});

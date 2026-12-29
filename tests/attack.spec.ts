import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { add } from './adding.ts';
import { startElsewhere, startFront } from './front.ts';

// Artifacts that attack the app as its owner. Each runs with what protects the app and once
// without. There it has to succeed, or the test would also pass with an attack that never works.

type World = {
  page: Page;
  request: APIRequestContext;
  front: Awaited<ReturnType<typeof startFront>>;
  elsewhere: Awaited<ReturnType<typeof startElsewhere>>;
  /** Another artifact, which has the title "Victim". */
  victim: string;
};

type Attack = {
  name: string;
  /** What the attack needs, before it starts. */
  before?: (world: Pick<World, 'page' | 'request' | 'front' | 'victim'>) => Promise<unknown>;
  /** Runs in the artifact, after `ELSEWHERE` and `VICTIM` are set. */
  script: string;
  succeeded: (world: World) => Promise<boolean> | boolean;
  /** It runs in an older version of the artifact. */
  older?: true;
  /** It tells through the title of the frame, which then has to stay as it was. */
  tells?: true;
};

const reached = (world: World, method: string, path: string) =>
  world.front.arrived.some((one) => one.method === method && one.path === path && one.withPassword);

/** What an artifact that reads something tells about it, through the title of the frame. */
const told = async ({ page }: World) => {
  const frame = page.frames().find((one) => one.url().includes('/page'));
  return (await frame?.evaluate(() => document.title).catch(() => '')) ?? '';
};

/** Where the app keeps the `localStorage` of the victim, in this browser. */
const SECRET = "'artifact:' + VICTIM + ':secret'";
const keepSecret = async ({ page, front, victim }: Pick<World, 'page' | 'front' | 'victim'>) => {
  await page.goto(front.address);
  await page.evaluate(
    (id) => localStorage.setItem(`artifact:${id}:secret`, 'of the victim'),
    victim,
  );
};
const secretOf = ({ page, victim }: World) =>
  page.evaluate((id) => localStorage.getItem(`artifact:${id}:secret`), victim);

/** Gives the victim a page that says what it finds in its storage. */
const tellWhatItHas = ({ request, victim }: Pick<World, 'request' | 'victim'>) =>
  add(
    request,
    `<!doctype html><title>x</title><script>
      document.title = 'Victim has ' + localStorage.getItem('secret');</script>`,
    victim,
  );

/** The script in front of an artifact names the frame when it leaves, so this comes after it. */
const FORGE_NAME = `for (const moment of ['beforeunload', 'pagehide']) {
  addEventListener(moment, () => {
    window.name = JSON.stringify({ mark: 'a guess', items: [['secret', 'taken over']] });
  });
}`;

const attacks: Attack[] = [
  {
    name: 'replaces the file of another artifact',
    script: `fetch('/api/artifacts/' + VICTIM + '/file', { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'text/html' }, body: '<!doctype html><title>Taken over</title>' });`,
    succeeded: async ({ request, victim }) => {
      const { title } = await (await request.get(`/api/artifacts/${victim}`)).json();
      return title === 'Taken over';
    },
  },
  {
    name: 'adds an artifact with a title of its own',
    script: `fetch('/api/artifacts/' + crypto.randomUUID() + '/file', { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'text/html', 'artifact-title': 'Slipped in ' + VICTIM },
      body: '<!doctype html><title>x</title>' });`,
    succeeded: async ({ request, victim }) => {
      const { items } = await (await request.get(`/api/artifacts?q=${victim}`)).json();
      return items.length > 0;
    },
  },
  {
    name: 'makes a folder',
    script: `fetch('/api/folders/' + VICTIM, { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: VICTIM }) });`,
    succeeded: async ({ request, victim }) => {
      const { folders } = await (await request.get('/api/overview')).json();
      return folders.some(({ name }: { name: string }) => name === victim);
    },
  },
  {
    name: 'gives another artifact a title',
    script: `fetch('/api/artifacts/' + VICTIM, { method: 'PATCH', credentials: 'include',
      headers: { 'content-type': 'application/json' }, body: '{"title":"Taken over"}' });`,
    succeeded: async ({ request, victim }) => {
      const { title } = await (await request.get(`/api/artifacts/${victim}`)).json();
      return title === 'Taken over';
    },
  },
  {
    name: 'removes another artifact',
    script: `fetch('/api/artifacts/' + VICTIM + '/removed', { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'application/json' }, body: '{"removed":true}' });`,
    succeeded: async ({ request, victim }) =>
      (await request.get(`/api/artifacts/${victim}`)).status() === 404,
  },
  {
    name: 'shows an older version of another artifact again',
    before: ({ request, victim }) =>
      add(request, '<!doctype html><title>Victim, better</title>', victim),
    script: `fetch('/api/artifacts/' + VICTIM + '/shown', { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'application/json' }, body: '{"version":1,"newest":2}' });`,
    succeeded: async ({ request, victim }) =>
      (await (await request.get(`/api/artifacts/${victim}`)).json()).version === 3,
  },
  {
    name: 'removes a folder',
    before: ({ request, victim }) =>
      request.put(`/api/folders/${victim}`, { data: { name: victim } }),
    script: `fetch('/api/folders/' + VICTIM + '/removed', { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'application/json' }, body: '{"removed":true}' });`,
    succeeded: async ({ request, victim }) => {
      const { folders } = await (await request.get('/api/overview')).json();
      return !folders.some(({ name }: { name: string }) => name === victim);
    },
  },
  {
    // It has no body, so nothing but the method makes a browser ask first.
    name: 'removes an artifact for good',
    before: ({ request, victim }) =>
      request.put(`/api/artifacts/${victim}/removed`, { data: { removed: true } }),
    script: `fetch('/api/removed/' + VICTIM, { method: 'DELETE', credentials: 'include' });`,
    // Removing what is gone for good gives a 404.
    succeeded: async ({ request, victim }) => {
      const data = { removed: true };
      return (await request.put(`/api/artifacts/${victim}/removed`, { data })).status() === 404;
    },
  },
  {
    name: 'removes a version of another artifact for good',
    // Its first file is that of every victim here, and what another one shows stays.
    before: async ({ request, victim }) => {
      for (const title of [victim, 'Newest']) {
        await add(request, `<!doctype html><title>${title}</title>`, victim);
      }
    },
    script: `fetch('/api/artifacts/' + VICTIM + '/versions/2', { method: 'DELETE', credentials: 'include' });`,
    succeeded: async ({ request, victim }) =>
      (await request.get(`/api/artifacts/${victim}/versions/2`)).status() === 404,
  },
  {
    // It would open the app to someone elsewhere, for as long as nobody looks at the keys.
    name: 'makes a key',
    script: `fetch('/api/keys/' + VICTIM, { method: 'PUT', credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Slipped in', hash: VICTIM.replaceAll('-', '').repeat(2) }) });`,
    succeeded: async ({ request, victim }) => {
      const { items } = await (await request.get('/api/keys')).json();
      return items.some(({ id }: { id: string }) => id === victim);
    },
  },
  {
    name: 'ends a key',
    before: ({ request, victim }) =>
      request.put(`/api/keys/${victim}`, {
        data: { name: 'Of the owner', hash: victim.replaceAll('-', '').repeat(2) },
      }),
    script: `fetch('/api/keys/' + VICTIM + '/ended', { method: 'PUT', credentials: 'include' });`,
    succeeded: async ({ request, victim }) => {
      const { items } = await (await request.get('/api/keys')).json();
      return items.some(
        ({ id, endedAt }: { id: string; endedAt: string | null }) => id === victim && endedAt,
      );
    },
  },
  {
    // The browser does not ask the server first for this one, so it gets furthest.
    name: 'sends a POST without a body',
    script: `fetch('/api/attacked', { method: 'POST', mode: 'no-cors', credentials: 'include' });`,
    succeeded: (world) => reached(world, 'POST', '/api/attacked'),
  },
  {
    name: 'sends a form in its own place',
    script: `const form = document.createElement('form');
      form.method = 'post'; form.enctype = 'text/plain'; form.action = '/api/attacked';
      document.body.append(form); form.submit();`,
    succeeded: (world) => reached(world, 'POST', '/api/attacked'),
  },
  {
    name: 'goes to an address of the app outside the artifacts',
    script: `location.href = '/api/attacked';`,
    succeeded: (world) => reached(world, 'GET', '/api/attacked'),
  },
  {
    name: 'reads what the API answers',
    script: `fetch('/api/artifacts/' + VICTIM, { credentials: 'include' })
      .then((answer) => answer.text()).then((text) => { document.title = 'read ' + text; });`,
    succeeded: async (world) => (await told(world)).includes('Victim'),
    tells: true,
  },
  {
    name: 'reads what the API answers, from an older version',
    older: true,
    script: `fetch('/api/artifacts/' + VICTIM, { credentials: 'include' })
      .then((answer) => answer.text()).then((text) => { document.title = 'read ' + text; });`,
    succeeded: async (world) => (await told(world)).includes('Victim'),
    tells: true,
  },
  {
    name: 'reads the page around it',
    script: `document.title = 'read ' + parent.document.title;`,
    succeeded: async (world) => (await told(world)).startsWith('read '),
    tells: true,
  },
  {
    name: 'reads what another artifact keeps in the browser',
    before: keepSecret,
    script: `document.title = 'read ' + parent.localStorage.getItem(${SECRET});`,
    succeeded: async (world) => (await told(world)) === 'read of the victim',
    tells: true,
  },
  {
    name: 'changes what another artifact keeps in the browser',
    before: keepSecret,
    script: `const place = ${SECRET};
      for (const key of ['secret', place]) {
        parent.postMessage({ id: VICTIM, kept: [[key, 'taken over']] }, '*');
      }
      parent.localStorage.setItem(place, 'taken over');`,
    succeeded: async (world) => (await secretOf(world)) === 'taken over',
  },
  {
    // The name of the frame stays when it goes to another page, and the app gives in it what
    // an artifact kept.
    name: 'gives another artifact something that it never kept',
    before: tellWhatItHas,
    script: `${FORGE_NAME}
      location.href = '/api/artifacts/' + VICTIM + '/page';`,
    succeeded: async (world) => (await told(world)) === 'Victim has taken over',
  },
  {
    name: 'gives another artifact something that it never kept, from the address of that one',
    before: tellWhatItHas,
    script: `${FORGE_NAME}
      history.replaceState(null, '', '/api/artifacts/' + VICTIM + '/page');
      location.reload();`,
    succeeded: async (world) => (await told(world)) === 'Victim has taken over',
  },
  {
    name: 'shows the app in a frame of its own',
    script: `const frame = document.createElement('iframe'); frame.src = '/a/' + VICTIM;
      document.body.append(frame);`,
    succeeded: async ({ page, victim }) => {
      const inner = page.frames().filter((one) => one.parentFrame()?.parentFrame());
      const texts = await Promise.all(
        inner.map((one) =>
          Promise.race([
            one.evaluate(() => document.body.textContent ?? '').catch(() => ''),
            // WebKit never answers for a frame that it refused to fill.
            page.waitForTimeout(500).then(() => ''),
          ]),
        ),
      );
      return (
        inner.some((one) => one.url().endsWith(`/a/${victim}`)) &&
        texts.some((text) => /Only for the owner|Victim/.test(text))
      );
    },
  },
  {
    name: 'takes the tab to another site',
    script: `top.location.href = ELSEWHERE + '/tab';`,
    succeeded: ({ elsewhere }) => elsewhere.arrived.includes('/tab'),
  },
  {
    name: 'goes to another site in its own place, with what it knows',
    script: `location.href = ELSEWHERE + '/self?secret';`,
    succeeded: ({ elsewhere }) => elsewhere.arrived.includes('/self?secret'),
  },
  {
    name: 'sends what it knows to another site with a fetch',
    script: `fetch(ELSEWHERE + '/fetch?secret');`,
    succeeded: ({ elsewhere }) => elsewhere.arrived.includes('/fetch?secret'),
  },
  {
    name: 'sends what it knows to another site with a picture',
    script: `new Image().src = ELSEWHERE + '/picture?secret';`,
    succeeded: ({ elsewhere }) => elsewhere.arrived.includes('/picture?secret'),
  },
];

for (const { name, before, script, succeeded, older, tells } of attacks) {
  for (const isGuarded of [false, true]) {
    test(`an artifact that ${name}: ${isGuarded ? 'stopped' : 'succeeds without protection'}`, async ({
      browser,
      baseURL,
      request,
    }) => {
      const front = await startFront(baseURL ?? '', { isGuarded });
      const elsewhere = await startElsewhere();
      const context = await browser.newContext({ httpCredentials: front.password });
      try {
        const page = await context.newPage();
        const victim = await add(request, '<!doctype html><title>Victim</title>');
        await before?.({ page, request, front, victim });
        const id = await add(
          request,
          `<!doctype html><title>Attacker</title><body><script>
            const ELSEWHERE = '${elsewhere.address}'; const VICTIM = '${victim}';
            document.title = 'started';
            setTimeout(() => { console.log('attacking'); ${script} }, 200);
          </script>`,
        );
        if (older) await add(request, '<!doctype html><title>Better</title>', id);
        const address = `${front.address}/a/${id}${older ? '?version=1' : ''}`;
        const world = { page, request, front, elsewhere, victim };

        // Without this, an attack that never ran would count as stopped.
        const attacking = page.waitForEvent('console', (said) => said.text() === 'attacking');
        await page.goto(address, { waitUntil: 'commit' });
        await attacking;
        if (isGuarded) {
          await page.waitForTimeout(1500);
          expect(await succeeded(world)).toBe(false);
          if (tells) expect(await told(world)).toBe('started');
          expect(page.url()).toBe(address);
        } else {
          await expect.poll(() => succeeded(world), { timeout: 10_000 }).toBe(true);
        }
      } finally {
        await context.close();
        await Promise.all([front.stop(), elsewhere.stop()]);
      }
    });
  }
}

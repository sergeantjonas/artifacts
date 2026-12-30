import { readFileSync } from 'node:fs';
import type * as z from 'zod/mini';
import type { Artifact, artifactsSchema } from '../src/contract/artifacts.ts';
import type { Overview } from '../src/contract/folders.ts';
import type { Version, versionsSchema } from '../src/contract/versions.ts';
import type { Answers, Shot, StoryShot } from './pictures.ts';

// What the pictures in portfolio/ show. All of it is made up: nothing here was ever in the app.

/** The time in the pictures. */
export const NOW = '2026-12-28T19:30:00+01:00';

const folders = ['Learning', 'Travel', 'Games', 'House'].map((name, index) => ({
  id: `00000000-0000-4000-8000-00000000000${index}`,
  name,
}));

const items = (
  [
    ['Colours that hold in the dark', 'Learning', '2026-12-28', 4],
    ['Night trains through Europe', 'Travel', '2026-12-27', 1],
    ['Chess openings, by feel', 'Games', '2026-12-24', 5],
    ['What a B-tree does on disk', 'Learning', '2026-12-21', 2],
    ['Plan for the kitchen', 'House', '2026-12-19', 7],
    ['How a cache goes stale', 'Learning', '2026-12-15', 3],
    ['Two weeks in the Azores', 'Travel', '2026-12-11', 4],
    ['Raft, one message at a time', 'Learning', '2026-12-06', 2],
    ['Board games for five', 'Games', '2026-11-28', 1],
    ['Heat pump, sums and all', 'House', '2026-11-22', 3],
    ['How fonts are hinted', 'Learning', '2026-11-17', 1],
    ['Walks from a station', 'Travel', '2026-11-09', 2],
  ] as const
).map(
  ([title, folder, day, versions], index): Artifact => ({
    id: `10000000-0000-4000-8000-0000000000${10 + index}`,
    title,
    size: 18_000 + index * 7_311,
    version: versions,
    versions,
    folder: folders.find(({ name }) => name === folder) ?? null,
    createdAt: `${day}T09:00:00Z`,
    changedAt: `${day}T10:00:00Z`,
  }),
);
const [open] = items;
if (!open) throw new Error('There is no artifact to open.');
const address = `/api/artifacts/${open.id}`;

const version = (number: number, createdAt: string, note: string | null): Version => ({
  number,
  createdAt,
  note,
  size: open.size - (open.version - number) * 1_900,
  // The first one came in by hand, and the others from a session.
  key: number === 1 ? null : 'Claude on the laptop',
  origin: number === 1 ? null : 'colours',
  alikeHere: 0,
  alikeElsewhere: 0,
  stays: number === open.version,
});

const page = readFileSync(new URL('./made-up-artifact.html', import.meta.url), 'utf8');

/** What the app asks, as it asks it, and what it hears. */
export const answers: Answers = {
  '/api/artifacts': { json: { items, next: null } satisfies z.infer<typeof artifactsSchema> },
  '/api/overview': {
    json: {
      folders: folders.map((folder) => ({
        ...folder,
        artifacts: items.filter((item) => item.folder?.id === folder.id).length,
      })),
      artifacts: items.length,
      inNoFolder: 0,
      used: 23_000_000,
      removed: 0,
    } satisfies Overview,
  },
  [address]: { json: open },
  [`${address}/page`]: { type: 'text/html', body: page },
  [`${address}/versions`]: {
    json: {
      items: [
        version(4, '2026-12-28T10:00:00Z', 'Leaves out the numbers that nobody could read'),
        version(3, '2026-12-27T20:12:00Z', 'Adds a light ground beside the dark one'),
        version(2, '2026-12-27T19:40:00Z', 'Says the contrast in each colour'),
        version(1, '2026-12-26T15:05:00Z', null),
      ],
      next: null,
    } satisfies z.infer<typeof versionsSchema>,
  },
};

const list: Shot = {
  path: '/',
  ready: async (page) => {
    await page.getByRole('link', { name: 'Walks from a station' }).waitFor();
    await page.getByText('23 of 100 MB').waitFor();
  },
};
const artifact: Shot = {
  path: `/a/${open.id}`,
  ready: async (page) => {
    await page.getByRole('heading', { name: open.title }).waitFor();
    await page.frameLocator('iframe').getByText('On a light ground').waitFor();
  },
};

/** For the room in Prism, and for when someone shares the link. */
export const room: { laptop: Shot; phone: Shot } = {
  laptop: { ...list, scale: 1.2 },
  phone: artifact,
};
export const share: Shot = list;

/** For the story, by the name that story.md uses: `versions` is `versions-1440.webp`. */
export const story: Record<string, StoryShot> = {
  versions: {
    ...artifact,
    scale: 1.25,
    ready: async (page) => {
      await artifact.ready(page);
      await page.getByRole('button', { name: `Version ${open.version}` }).click();
      await page.getByText('First version').waitFor();
    },
  },
};

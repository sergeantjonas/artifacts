import * as z from 'zod/mini';
import { artifactPathSchema } from './artifacts.ts';
import { lineSchema } from './page.ts';

/** What one key may add in 24 hours, in bytes, so that it cannot fill everything at once. */
export const MOST_A_DAY = 100_000_000;

/**
 * What each version counts for at least, also with a content that is there already. So a key
 * makes no more than 2,000 of them in 24 hours.
 */
export const COUNTS_AT_LEAST = 50_000;

/** In front of a key, so that whoever finds one knows what it is for. */
export const KEY_START = 'artifacts_';

/** What `PUT /api/keys/:id` takes. The page makes the key, and the server never sees it there. */
export const newKeySchema = z.object({
  name: lineSchema(60, 'Give it a name.'),
  /** The SHA-256 of the whole key. */
  hash: z.string().check(z.regex(/^[0-9a-f]{64}$/)),
});

export const keyPathSchema = z.object({ id: z.uuid() });

export const keySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.nullable(z.iso.datetime()),
  /** Whoever has it is refused from then on. */
  endedAt: z.nullable(z.iso.datetime()),
  /** What it added in the last 24 hours, of `MOST_A_DAY`. */
  added: z.number(),
});

export type Key = z.infer<typeof keySchema>;

/** What `GET /api/keys` answers, with the newest first. */
export const keysSchema = z.object({ items: z.array(keySchema), next: z.nullable(z.string()) });

/** A version that came in with a key. */
export const cameInSchema = z.object({
  artifact: z.object({ id: z.uuid(), title: z.string(), isRemoved: z.boolean() }),
  number: z.number(),
  note: z.nullable(z.string()),
  /** The project and the session, in the words of the program that sent it. Nobody checks them. */
  origin: z.nullable(z.string()),
  session: z.nullable(z.string()),
  createdAt: z.iso.datetime(),
  /** The number of the version that shows now. */
  newest: z.number(),
  /** The artifact shows this file now, as this version or as a later one. */
  shows: z.boolean(),
  /** The version that came before it. Null when there is none any more. */
  before: z.nullable(z.number()),
});

export type CameIn = z.infer<typeof cameInSchema>;

export const cameInQuerySchema = z.object({ after: z.optional(z.string()) });

/** What `GET /api/keys/:id/versions` answers, with the newest first. */
export const cameInListSchema = z.object({
  items: z.array(cameInSchema),
  next: z.nullable(z.string()),
});

// The rest is what a program with a key asks, under `/api/with-key/`.

export const foundQuerySchema = z.object({
  after: z.optional(z.string()),
  /** What has to be in the title. */
  q: z.optional(
    z.string().check(
      z.maxLength(200),
      z.refine((words) => !words.includes('\0')),
    ),
  ),
});

/** What `GET /api/with-key/artifacts` answers. */
export const foundSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      folder: z.nullable(z.string()),
      version: z.number(),
      changedAt: z.iso.datetime(),
    }),
  ),
  next: z.nullable(z.string()),
});

/** What goes along with a file, each written with `encodeURIComponent`. */
export const storeHeadersSchema = z.object({
  /** The name of a folder that is there, for a new artifact. */
  'artifact-folder': z.optional(z.string()),
  'artifact-note': z.optional(z.string()),
  'artifact-origin': z.optional(z.string()),
  'artifact-session': z.optional(z.string()),
});

export const noteSchema = lineSchema(200, 'Leave the note out when it is empty.');
/** A project, a session, or the name of a folder. */
export const nameSchema = lineSchema(100, 'Leave it out when it is empty.');

/** What `PUT /api/with-key/artifacts/:id/file` answers. */
export const storedSchema = z.extend(artifactPathSchema, {
  title: z.string(),
  version: z.number(),
  /** False when the artifact showed this same file already. */
  isNew: z.boolean(),
});

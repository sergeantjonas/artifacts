import * as z from 'zod/mini';
import { folderSchema } from './folders.ts';
import { titleSchema } from './page.ts';

/** The most that one file may be, in bytes. nginx on the server stops at 8 MB. */
export const MOST_BYTES = 5_000_000;

/** For the artifacts that are in no folder, in the place of the id of one. */
export const NO_FOLDER = 'none';

/** What `GET /api/artifacts/:id` answers, and each item of the list. */
export const artifactSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** Of the file that shows, in bytes. */
  size: z.number(),
  /** The number of the version that shows. */
  version: z.number(),
  /** How many there are, with the one that shows. */
  versions: z.number(),
  folder: z.nullable(folderSchema),
  createdAt: z.iso.datetime(),
  /** When its newest version came. */
  changedAt: z.iso.datetime(),
});

export type Artifact = z.infer<typeof artifactSchema>;

export const artifactPathSchema = z.object({ id: z.uuid() });

/** What `PATCH /api/artifacts/:id` takes. What is left out stays, also when it just changed. */
export const changeSchema = z.object({
  title: z.optional(titleSchema),
  folder: z.optional(z.union([z.uuid(), z.literal(NO_FOLDER)])),
});

/** What goes along with a file. In headers, because the file is the body. */
export const fileHeadersSchema = z.object({
  /** One that somebody typed, written with `encodeURIComponent`. A next file leaves it alone. */
  'artifact-title': z.optional(z.string()),
  'artifact-folder': z.optional(z.union([z.uuid(), z.literal(NO_FOLDER)])),
});

/** How many come at once in the list. */
export const PER_PAGE = 50;

/** Which artifacts to answer. */
export const artifactsQuerySchema = z.object({
  /** Those after the last page, or the first ones. */
  after: z.optional(z.string()),
  folder: z.optional(z.union([z.uuid(), z.literal(NO_FOLDER)])),
  /** What has to be in the title. */
  q: z.optional(
    // Postgres refuses the character 0.
    z.string().check(
      z.maxLength(200),
      z.refine((words) => !words.includes('\0')),
    ),
  ),
  /** The whole title, with capitals or without. */
  title: z.optional(titleSchema),
});

/** What `GET /api/artifacts` answers. */
export const artifactsSchema = z.object({
  items: z.array(artifactSchema),
  /** What the next page starts after. Null when this is the last one. */
  next: z.nullable(z.string()),
});

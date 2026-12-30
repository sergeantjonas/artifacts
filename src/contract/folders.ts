import * as z from 'zod/mini';
import { lineSchema } from './page.ts';

/**
 * All files together, with older versions and removed artifacts, in bytes. Every night a copy of
 * all of them is made, and kept for 14 days here, 90 on the other server and 30 at Backblaze.
 */
export const MOST_TOGETHER = 300_000_000;

export const folderSchema = z.object({ id: z.uuid(), name: z.string() });

export const folderPathSchema = z.object({ id: z.uuid() });

/** What `PUT /api/folders/:id` takes. */
export const folderNameSchema = z.object({ name: lineSchema(60, 'Give it a name.') });

export type Folder = z.infer<typeof folderSchema>;

/** What `GET /api/overview` answers: what stands around the list. */
export const overviewSchema = z.object({
  /** By name, each with how many artifacts are in it. */
  folders: z.array(z.extend(folderSchema, { artifacts: z.number() })),
  /** How many artifacts there are, in a folder or not. */
  artifacts: z.number(),
  /** How many of those are in no folder. */
  inNoFolder: z.number(),
  /** What all files take together, of `MOST_TOGETHER`. */
  used: z.number(),
  /** How many artifacts and folders were removed, and can come back. */
  removed: z.number(),
});

export type Overview = z.infer<typeof overviewSchema>;

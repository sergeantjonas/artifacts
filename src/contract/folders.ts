import * as z from 'zod/mini';

/** All files together, with older versions and removed artifacts, in bytes. */
export const MOST_TOGETHER = 100_000_000;

export const folderSchema = z.object({ id: z.uuid(), name: z.string() });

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
});

export type Overview = z.infer<typeof overviewSchema>;

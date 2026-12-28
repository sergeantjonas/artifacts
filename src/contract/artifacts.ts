import * as z from 'zod/mini';

/** The most that one file may be, in bytes. nginx on the server stops at 8 MB. */
export const MOST_BYTES = 5_000_000;

/** What `GET /api/artifacts/:id` answers, and each item of the list. */
export const artifactSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** Of its file, in bytes. */
  size: z.number(),
  createdAt: z.iso.datetime(),
});

export type Artifact = z.infer<typeof artifactSchema>;

export const artifactPathSchema = z.object({ id: z.uuid() });

/** Which artifacts to answer: those after the last page, or the first ones. */
export const artifactsQuerySchema = z.object({ after: z.optional(z.string()) });

/** What `GET /api/artifacts` answers. */
export const artifactsSchema = z.object({
  items: z.array(artifactSchema),
  /** What the next page starts after. Null when this is the last one. */
  next: z.nullable(z.string()),
});

import * as z from 'zod/mini';
import { folderNameSchema } from './folders.ts';

/** What `PUT …/removed` takes: `true` removes, and `false` takes back. */
export const removeSchema = z.object({ removed: z.boolean() });

/** The same for a folder. It can come back under another name, when its own is in use. */
export const removeFolderSchema = z.object({
  removed: z.boolean(),
  name: z.optional(folderNameSchema.shape.name),
});

export const isRemovedSchema = z.object({ id: z.uuid(), removed: z.boolean() });

/** What `DELETE /api/removed/:id` answers: how much room it gave, in bytes. */
export const freedSchema = z.object({ freed: z.number() });

export const removedArtifactSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  /** Of all its versions together, in bytes. */
  size: z.number(),
  removedAt: z.iso.datetime(),
});

export const removedQuerySchema = z.object({ after: z.optional(z.string()) });

/** What `GET /api/removed` answers, with the last removed one first. */
export const removedArtifactsSchema = z.object({
  items: z.array(removedArtifactSchema),
  next: z.nullable(z.string()),
});

export const removedFolderSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** How many artifacts come back into it. */
  artifacts: z.number(),
  removedAt: z.iso.datetime(),
});

/** What `GET /api/removed/folders` answers. */
export const removedFoldersSchema = z.object({
  items: z.array(removedFolderSchema),
  next: z.nullable(z.string()),
});

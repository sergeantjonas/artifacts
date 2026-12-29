import * as z from 'zod/mini';
import { artifactPathSchema } from './artifacts.ts';

const numberSchema = z.coerce.number().check(z.int(), z.gte(1), z.lte(2_147_483_647));

export const versionPathSchema = z.extend(artifactPathSchema, { number: numberSchema });

/** What `GET /api/artifacts/:id/versions/:number` answers, and each item of the list. */
export const versionSchema = z.object({
  number: z.number(),
  /** Of its file, in bytes. */
  size: z.number(),
  /** What it changes, in the words of whoever sent it. */
  note: z.nullable(z.string()),
  /** The name of the key that it came with. Null when the owner did it in the app. */
  key: z.nullable(z.string()),
  /** The project, in the words of the program that sent it. */
  origin: z.nullable(z.string()),
  createdAt: z.iso.datetime(),
  /** How many other versions have the same file, and go along when this one goes for good. */
  alikeHere: z.number(),
  alikeElsewhere: z.number(),
  /** An artifact shows this file now, this one or another, so it cannot go. */
  stays: z.boolean(),
});

export type Version = z.infer<typeof versionSchema>;

export const versionsQuerySchema = z.object({ after: z.optional(z.string()) });

/** What `GET /api/artifacts/:id/versions` answers, with the newest first. */
export const versionsSchema = z.object({
  items: z.array(versionSchema),
  next: z.nullable(z.string()),
});

/** What `PUT /api/artifacts/:id/shown` takes. */
export const showSchema = z.object({
  /** The one that has to show again. */
  version: numberSchema,
  /** The newest one that whoever asks knows of, so that it hides none that came in since. */
  newest: numberSchema,
});

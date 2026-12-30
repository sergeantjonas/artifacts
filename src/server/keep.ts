import { createHash } from 'node:crypto';
import { Refusal } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type * as z from 'zod/mini';
import { MOST_TOGETHER } from '../contract/folders.ts';
import { START, titleOf } from '../contract/page.ts';
import type { showSchema } from '../contract/versions.ts';
import * as schema from './db/schema.ts';
import { countAddition, refuseEnded } from './key-limits.ts';
import { type Transaction, takeTurn } from './turn.ts';

const { artifacts, files, folders, versions } = schema;

type Along = {
  /** One that somebody typed. Left out, the file has its own. */
  title: string | undefined;
  /** Null is no folder. Left out, it stays where it is. */
  folderId: string | null | undefined;
  /** The program that sent it. Left out, the owner did it in the app. */
  by?: By;
};

type By = {
  keyId: string;
  origin: string | undefined;
  session: string | undefined;
  note: string | undefined;
};

/** The version that shows after it, and whether that one is new. */
type Kept = { number: number; isNew: boolean };

/** The one way in for a file: makes the artifact, or gives it one more version. */
export async function keep(
  db: Database<typeof schema>,
  id: string,
  file: Buffer,
  { title: typed, folderId, by }: Along,
): Promise<Kept> {
  const hash = createHash('sha256').update(file).digest('hex');
  const title = titleOf(file);
  const size = file.length;
  return db.transaction(async (tx) => {
    await takeTurn(tx);
    // It can have ended while the file was on its way.
    if (by) await refuseEnded(tx, by.keyId);
    const [there] = await tx
      .select({ removedAt: artifacts.removedAt, folderId: folders.id })
      .from(artifacts)
      .leftJoin(folders, and(eq(folders.id, artifacts.folderId), isNull(folders.removedAt)))
      .where(eq(artifacts.id, id));
    if (there?.removedAt) throw new Refusal(409, 'This artifact was removed.');
    if (by && there && folderId !== undefined && folderId !== there.folderId) {
      throw new Refusal(409, 'This artifact is in another folder, and a key does not move it.');
    }
    const last = await lastOf(tx, id);
    if (folderId) await refuseGone(tx, folderId);
    const along = {
      ...(typed !== undefined && { title: typed, hasOwnTitle: true }),
      ...(folderId !== undefined && { folderId }),
    };
    // The same file again, such as after an answer that got lost.
    if (last?.hash === hash) {
      if (Object.keys(along).length > 0) {
        await tx.update(artifacts).set(along).where(eq(artifacts.id, id));
      }
      return { number: last.number, isNew: false };
    }

    const [known] = await tx.select({ hash: files.hash }).from(files).where(eq(files.hash, hash));
    if (by) await countAddition(tx, by.keyId, known ? 0 : size);
    if (!known) {
      const [all] = await tx.select({ size: sql`sum(${files.size})`.mapWith(Number) }).from(files);
      if ((all?.size ?? 0) + size > MOST_TOGETHER) {
        throw new Refusal(
          413,
          `There is no room for this file: all together may be ${MOST_TOGETHER / 1_000_000} MB.`,
        );
      }
      await tx.insert(files).values({ hash, bytes: file, size });
    }
    await tx
      .insert(artifacts)
      .values({ id, title, ...along })
      .onConflictDoUpdate({
        target: artifacts.id,
        set: { title: unlessTyped(title), changedAt: sql`now()`, ...along },
      });
    const number = (last?.number ?? 0) + 1;
    await tx.insert(versions).values({ artifactId: id, number, fileHash: hash, ...by });
    return { number, isNew: true };
  });
}

/** Gives the artifact one more version, with the file of an older one. */
export async function goBack(
  db: Database<typeof schema>,
  id: string,
  { version: number, newest }: z.infer<typeof showSchema>,
): Promise<void> {
  await db.transaction(async (tx) => {
    await takeTurn(tx);
    const [older] = await tx
      .select({
        hash: files.hash,
        // Only where the title can be, because a file is up to 5 MB.
        start: sql<Buffer>`substring(${files.bytes} from 1 for ${START})`,
      })
      .from(versions)
      .innerJoin(artifacts, and(eq(artifacts.id, versions.artifactId), isNull(artifacts.removedAt)))
      .innerJoin(files, eq(files.hash, versions.fileHash))
      .where(and(eq(versions.artifactId, id), eq(versions.number, number)));
    const last = await lastOf(tx, id);
    if (!older || !last) throw new Refusal(404, 'There is no such version.');
    // It shows already, such as after an answer that got lost.
    if (last.hash === older.hash) return;
    if (last.number !== newest) {
      throw new Refusal(409, `Version ${last.number} came in meanwhile, so it still shows.`);
    }

    await tx
      .update(artifacts)
      .set({ title: unlessTyped(titleOf(older.start)), changedAt: sql`now()` })
      .where(eq(artifacts.id, id));
    const note = `Back to version ${number}`;
    await tx
      .insert(versions)
      .values({ artifactId: id, number: last.number + 1, fileHash: older.hash, note });
  });
}

const unlessTyped = (title: string) =>
  sql`case when ${artifacts.hasOwnTitle} then ${artifacts.title} else ${title} end`;

async function lastOf(tx: Transaction, id: string) {
  const [last] = await tx
    .select({ number: versions.number, hash: versions.fileHash })
    .from(versions)
    .where(eq(versions.artifactId, id))
    .orderBy(desc(versions.number))
    .limit(1);
  return last;
}

/** What is in a removed folder counts as being in none, so it would not be where it was put. */
export async function refuseGone(tx: Transaction, folderId: string): Promise<void> {
  const [folder] = await tx
    .select({ id: folders.id })
    .from(folders)
    .where(and(eq(folders.id, folderId), isNull(folders.removedAt)))
    // It waits for a removal that is under way, and then sees it.
    .for('share');
  if (folder) return;
  const message = 'This folder is not there any more. Choose another one.';
  throw new Refusal(409, message, [{ in: 'body', path: ['folder'], message }]);
}

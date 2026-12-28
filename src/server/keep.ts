import { createHash } from 'node:crypto';
import { Refusal } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { desc, eq, sql } from 'drizzle-orm';
import * as schema from './db/schema.ts';
import { titleOf } from './page/title.ts';
import { takeTurn } from './turn.ts';

const { artifacts, files, versions } = schema;

/**
 * All files together, with older versions and removed artifacts, in bytes. The old columns of
 * `artifacts` do not count.
 */
const MOST_TOGETHER = 100_000_000;

/** The way in for a file that is sent: makes the artifact, or gives it one more version. */
export async function keep(db: Database<typeof schema>, id: string, file: Buffer): Promise<void> {
  const hash = createHash('sha256').update(file).digest('hex');
  const title = titleOf(file);
  const size = file.length;
  await db.transaction(async (tx) => {
    await takeTurn(tx);
    const [there] = await tx
      .select({ removedAt: artifacts.removedAt })
      .from(artifacts)
      .where(eq(artifacts.id, id));
    if (there?.removedAt) throw new Refusal(409, 'This artifact was removed.');
    const [last] = await tx
      .select({ number: versions.number, hash: versions.fileHash })
      .from(versions)
      .where(eq(versions.artifactId, id))
      .orderBy(desc(versions.number))
      .limit(1);
    // The same file again, such as after an answer that got lost.
    if (last?.hash === hash) return;

    const [known] = await tx.select({ hash: files.hash }).from(files).where(eq(files.hash, hash));
    if (!known) {
      const [all] = await tx.select({ size: sql`sum(${files.size})`.mapWith(Number) }).from(files);
      if ((all?.size ?? 0) + size > MOST_TOGETHER) {
        throw new Refusal(413, 'There is no room for this file: all together may be 100 MB.');
      }
      await tx.insert(files).values({ hash, bytes: file, size });
    }
    const newest = { file, size, hash, changedAt: sql`now()` };
    const itsTitle = sql`case when ${artifacts.hasOwnTitle} then ${artifacts.title} else ${title} end`;
    await tx
      .insert(artifacts)
      .values({ id, title, ...newest })
      .onConflictDoUpdate({ target: artifacts.id, set: { title: itsTitle, ...newest } });
    const number = (last?.number ?? 0) + 1;
    await tx.insert(versions).values({ artifactId: id, number, fileHash: hash });
  });
}

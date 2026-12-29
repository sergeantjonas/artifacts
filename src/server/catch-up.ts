import type { Server } from '@vyoh/server';
import type { Database } from '@vyoh/server/database';
import { sql } from 'drizzle-orm';
import type * as schema from './db/schema.ts';
import { takeTurn } from './turn.ts';

/**
 * Makes a version of each file that only the old columns of `artifacts` have, before the
 * first answer. The app from before it had versions writes those: until it stops, and again
 * after going back to it. Not at the start of the server, because the check of a new version
 * starts one too, while the one before still writes. Once is enough, because the deployer
 * stops the one before first.
 *
 * So the first `GET` can write. Nothing in the request has a part in that, and a second time
 * changes nothing.
 */
export function catchUpFirst(app: Server, db: Database<typeof schema>): void {
  let done: Promise<void> | undefined;
  app.addHook('onRequest', () => {
    done ??= catchUp(db).catch((error) => {
      // The next request tries again.
      done = undefined;
      throw error;
    });
    return done;
  });
}

async function catchUp(db: Database<typeof schema>): Promise<void> {
  await db.transaction(async (tx) => {
    // Every request waits for this, and would fail again and again on the usual 5 seconds.
    await tx.execute(sql`set local statement_timeout = '1min'`);
    await takeTurn(tx);
    // Compared with the newest version, and not with any: the file of version 1 can come
    // again after version 2.
    await tx.execute(sql`
      with late as materialized (
        select a.id, a.hash, coalesce(newest.number, 0) + 1 as number
        from artifacts a
        left join lateral (
          select v.number, v.file_hash from versions v
          where v.artifact_id = a.id order by v.number desc limit 1
        ) newest on true
        where a.hash is not null and a.hash is distinct from newest.file_hash
      ), contents as (
        insert into files (hash, bytes, size)
        select distinct on (a.hash) a.hash, a.file, a.size from artifacts a join late using (id)
        on conflict do nothing
      ), added as (
        insert into versions (artifact_id, number, file_hash) select id, number, hash from late
      )
      update artifacts set changed_at = now() from late where artifacts.id = late.id`);
  });
}

import type { Database } from '@vyoh/server/database';
import { sql } from 'drizzle-orm';
import type * as schema from './db/schema.ts';

export type Transaction = Parameters<Parameters<Database<typeof schema>['transaction']>[0]>[0];

// Any number, as long as it is not that of `migrate` in `@vyoh/server`.
const LOCK = 1;

/**
 * Waits until no other transaction changes files or versions, and keeps the turn until its
 * own end. Two at once could take the same number, or be too large together.
 */
export const takeTurn = (tx: Transaction) => tx.execute(sql`select pg_advisory_xact_lock(${LOCK})`);

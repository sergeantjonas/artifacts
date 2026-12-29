import { Refusal } from '@vyoh/server';
import { dates, en } from '@vyoh/server/dates';
import { and, asc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import { COUNTS_AT_LEAST, MOST_A_DAY } from '../contract/keys.ts';
import * as schema from './db/schema.ts';
import type { Transaction } from './turn.ts';

const { keyAdditions, keys } = schema;
const { keyId, size, addedAt } = keyAdditions;

const DAY = 24 * 60 * 60 * 1000;
/** For a query: whether it still counts. */
export const isOfLastDay = gt(addedAt, sql`now() - interval '24 hours'`);

const { moment } = dates('Europe/Brussels', en);

export const noKey = () => new Refusal(401, 'This needs a key from the app that was not ended.');

export async function refuseEnded(tx: Transaction, key: string): Promise<void> {
  const [found] = await tx
    .select({ id: keys.id })
    .from(keys)
    .where(and(eq(keys.id, key), isNull(keys.endedAt)))
    // Ending it waits for this file, and then nothing comes in after it.
    .for('share');
  if (!found) throw noKey();
}

/** Counts a version for its key, or refuses it. Needs the turn, or two could both still fit. */
export async function countAddition(tx: Transaction, key: string, bytes: number): Promise<void> {
  const counts = Math.max(bytes, COUNTS_AT_LEAST);
  await tx
    .delete(keyAdditions)
    .where(and(eq(keyId, key), lte(addedAt, sql`now() - interval '24 hours'`)));
  const before = await tx
    .select({ size, addedAt })
    .from(keyAdditions)
    .where(eq(keyId, key))
    .orderBy(asc(addedAt));
  let left = before.reduce((sum, one) => sum + one.size, 0) + counts - MOST_A_DAY;
  if (left > 0) {
    // The oldest go first, until this one fits.
    const last = before.find((one) => {
      left -= one.size;
      return left <= 0;
    });
    const at = new Date((last?.addedAt ?? new Date()).getTime() + DAY);
    throw new Refusal(
      413,
      `A key adds at most ${MOST_A_DAY / 1_000_000} MB in 24 hours. There is room for this again on ${moment(at.toISOString())}, in Brussels.`,
    );
  }
  await tx.insert(keyAdditions).values({ keyId: key, size: counts });
}

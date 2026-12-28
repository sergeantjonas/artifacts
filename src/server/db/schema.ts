import { sql } from 'drizzle-orm';
import { customType, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

// Every table has to be exported from this file: `pnpm verify` reads them here.

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

export const artifacts = pgTable(
  'artifacts',
  {
    // Whoever adds an artifact makes its id, so sending it twice makes one.
    id: uuid().primaryKey(),
    title: text().notNull(),
    /** Up to 5 MB, so a query names its columns and leaves this one out. */
    file: bytea().notNull(),
    size: integer().notNull(),
    hash: text().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** Gone from every list and route, and still there to take back. */
    removedAt: timestamp('removed_at', { withTimezone: true }),
  },
  ({ createdAt, id, removedAt }) => [index().on(createdAt, id).where(sql`${removedAt} is null`)],
);

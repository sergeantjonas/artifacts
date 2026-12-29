import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Every table has to be exported from this file: `pnpm verify` reads them here.

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });
const moment = (name: string) => timestamp(name, { withTimezone: true });

/** One level. What is in a removed one counts as being in no folder. */
export const folders = pgTable(
  'folders',
  {
    id: uuid().primaryKey(),
    name: text().notNull(),
    createdAt: moment('created_at').notNull().defaultNow(),
    removedAt: moment('removed_at'),
  },
  ({ name, removedAt }) => [
    uniqueIndex('folders_name').on(sql`lower(${name})`).where(sql`${removedAt} is null`),
  ],
);

export const artifacts = pgTable(
  'artifacts',
  {
    // Whoever adds an artifact makes its id, so sending it twice makes one.
    id: uuid().primaryKey(),
    title: text().notNull(),
    /** Someone typed the title, so a new file leaves it alone. */
    hasOwnTitle: boolean('has_own_title').notNull().default(false),
    folderId: uuid('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    /** Its id on claude.ai, so a link to it there finds it here. */
    claudeId: uuid('claude_id'),
    createdAt: moment('created_at').notNull().defaultNow(),
    /** When it got its newest version. */
    changedAt: moment('changed_at').notNull().defaultNow(),
    /** Gone from every list and route, and still there to take back. */
    removedAt: moment('removed_at'),
  },
  ({ createdAt, changedAt, folderId, claudeId, id, removedAt }) => [
    index().on(createdAt, id).where(sql`${removedAt} is null`),
    index().on(changedAt, id).where(sql`${removedAt} is null`),
    index().on(folderId, changedAt, id).where(sql`${removedAt} is null`),
    index().on(removedAt, id).where(sql`${removedAt} is not null`),
    uniqueIndex('artifacts_claude_id').on(claudeId).where(sql`${removedAt} is null`),
  ],
);

/** Each content once, under its SHA-256. The only table to read a file from. */
export const files = pgTable('files', {
  hash: text().primaryKey(),
  /** Up to 5 MB, so a query names its columns and leaves this one out. */
  bytes: bytea().notNull(),
  size: integer().notNull(),
});

/** Programs that may add. Only the hash of a key is here. */
export const keys = pgTable('keys', {
  id: uuid().primaryKey(),
  name: text().notNull(),
  hash: text().notNull().unique(),
  createdAt: moment('created_at').notNull().defaultNow(),
  lastUsedAt: moment('last_used_at'),
  endedAt: moment('ended_at'),
});

/**
 * What a key added in the last 24 hours. Apart from `versions`, because removing one gives
 * the key nothing back.
 */
export const keyAdditions = pgTable(
  'key_additions',
  {
    id: uuid().primaryKey().defaultRandom(),
    keyId: uuid('key_id')
      .notNull()
      .references(() => keys.id, { onDelete: 'cascade' }),
    size: integer().notNull(),
    addedAt: moment('added_at').notNull().defaultNow(),
  },
  ({ keyId, addedAt }) => [index().on(keyId, addedAt)],
);

/** The one with the highest number shows. Every artifact has one. */
export const versions = pgTable(
  'versions',
  {
    artifactId: uuid('artifact_id')
      .notNull()
      .references(() => artifacts.id, { onDelete: 'cascade' }),
    number: integer().notNull(),
    fileHash: text('file_hash')
      .notNull()
      .references(() => files.hash),
    /** Null when the owner did it in the app. */
    keyId: uuid('key_id').references(() => keys.id),
    /** What the program says of itself: the project, and its session. Nobody checks these. */
    origin: text(),
    session: text(),
    note: text(),
    createdAt: moment('created_at').notNull().defaultNow(),
  },
  ({ artifactId, number, fileHash, keyId, createdAt }) => [
    primaryKey({ columns: [artifactId, number] }),
    index().on(fileHash),
    index().on(keyId, createdAt, artifactId, number).where(sql`${keyId} is not null`),
  ],
);

/** Links in the newest file, to an id here or on claude.ai. Its artifact may come later. */
export const foundLinks = pgTable(
  'found_links',
  {
    fromId: uuid('from_id')
      .notNull()
      .references(() => artifacts.id, { onDelete: 'cascade' }),
    target: uuid().notNull(),
  },
  ({ fromId, target }) => [primaryKey({ columns: [fromId, target] }), index().on(target)],
);

/** Made by hand. It has no direction, so the lower id comes first. */
export const connections = pgTable(
  'connections',
  {
    aId: uuid('a_id')
      .notNull()
      .references(() => artifacts.id, { onDelete: 'cascade' }),
    bId: uuid('b_id')
      .notNull()
      .references(() => artifacts.id, { onDelete: 'cascade' }),
    createdAt: moment('created_at').notNull().defaultNow(),
  },
  ({ aId, bId }) => [
    primaryKey({ columns: [aId, bId] }),
    index().on(bId),
    check('connections_order', sql`${aId} < ${bId}`),
  ],
);

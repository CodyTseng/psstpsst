import { integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { accounts } from './accounts';

/** Durable revisions protect unsynced private-list plaintext across restarts. */
export const privateListSyncState = sqliteTable(
  'private_list_sync_state',
  {
    accountPubkey: text('account_pubkey')
      .notNull()
      .references(() => accounts.pubkey, { onDelete: 'cascade' }),
    kind: integer('kind').notNull().default(30000),
    dTag: text('d_tag').notNull(),
    revision: integer('revision').notNull().default(0),
    dirty: integer('dirty', { mode: 'boolean' }).notNull().default(false),
    eventId: text('event_id'),
    draft: text('draft', { mode: 'json' }).$type<string[][]>(),
    /** A null event ID marks the local baseline before the first synchronized edit. */
    snapshot: text('snapshot', { mode: 'json' }).$type<{
      eventId: string | null;
      tags: string[][];
    }>(),
  },
  (t) => [primaryKey({ columns: [t.accountPubkey, t.kind, t.dTag] })],
);

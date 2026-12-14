import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, index, primaryKey } from 'drizzle-orm/sqlite-core';

import type { Rumor } from './types';

export const messages = sqliteTable(
  'messages',
  {
    /** The account that owns this copy of the message. Every account keeps its
     * own row even for the same rumor: when two accounts on this device DM each
     * other they each receive (and store) their own gift wrap, so the shared
     * `id` is no longer a global identity — `(account_pubkey, id)` is. This is
     * what isolates one account's history (and a future per-account wipe) from
     * another's. */
    accountPubkey: text('account_pubkey').notNull(),
    id: text('id').notNull(),
    conversationKey: text('conversation_key').notNull(),
    senderPubkey: text('sender_pubkey').notNull(),
    kind: integer('kind').notNull(),
    content: text('content').notNull(),
    deleted: integer('deleted', { mode: 'boolean' }).notNull().default(false),
    disappearAfterSeconds: integer('disappear_after_seconds'),
    expiresAt: integer('expires_at'),
    createdAt: integer('created_at').notNull(),
    /** Normalized authenticated `ms` tag, or the legacy second floor. Equal
     * values use the smaller event ID as the newer message. */
    orderAt: integer('order_at').notNull(),
    replyToId: text('reply_to_id'),
    subject: text('subject'),
    tags: text('tags', { mode: 'json' }).$type<string[][]>().notNull(),
    rumor: text('rumor', { mode: 'json' }).$type<Rumor>().notNull(),
    /** Coarse, list-facing delivery result for locally-authored messages. Relay
     * jobs update it from acknowledgements; UI progress never overrides it from
     * a separate in-memory delivery copy. */
    deliveryStatus: text('delivery_status', {
      enum: ['queued', 'sent', 'partial', 'failed'],
    }),
    /** Whole-message failure before relay copies could be created. Per-relay
     * failures stay on `message_delivery_copies.relays`. */
    deliveryError: text('delivery_error'),
    /**
     * Relays the incoming gift wrap was seen on (best-effort, captured at
     * receive time and persisted so the message-info drawer can show it after a
     * restart). Null for our own outgoing messages and for messages received
     * before this was tracked.
     */
    sourceRelays: text('source_relays', { mode: 'json' }).$type<string[]>(),
  },
  (t) => [
    primaryKey({ columns: [t.accountPubkey, t.id] }),
    index('idx_msg_expiry')
      .on(t.accountPubkey, t.expiresAt)
      .where(sql`${t.expiresAt} IS NOT NULL`),
    index('idx_msg_reaction_retractions')
      .on(t.accountPubkey, t.conversationKey, t.replyToId, t.senderPubkey)
      .where(sql`${t.kind} = 5`),
    index('idx_msg_conv_time').on(t.accountPubkey, t.conversationKey, t.orderAt, t.id),
  ],
);

import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';

/**
 * Skip decryption for processed incoming gift wraps (kind 1059) and self copies
 * created by this device. The outer event id is globally unique. Keep the
 * account pubkey so the rows can be purged with the account.
 */
export const processedGiftWraps = sqliteTable(
  'processed_gift_wraps',
  {
    id: text('id').primaryKey(),
    accountPubkey: text('account_pubkey').notNull(),
    processedAt: integer('processed_at').notNull(),
  },
  (t) => [index('idx_pgw_account').on(t.accountPubkey)],
);

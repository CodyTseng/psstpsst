import { and, count, eq, gt, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';

import { db, type Database } from '@/db/client';
import { conversations, messages, type Rumor } from '@/db/schema';
import { messageOrderAt, type MessageOrderKey as ReadCursor } from '@/lib/nostr/message-order';
import { profileAsync, type PerfSpan } from '@/lib/perf/profiler';

/** SQL predicate: a message is strictly after the `(order_at, id)` cursor. */
function unreadAfterCursor(c: ReadCursor) {
  if (!c.id) return gt(messages.orderAt, c.orderAt);
  // Keep a lower bound on the conversation time index even with a tie-break.
  return and(
    gte(messages.orderAt, c.orderAt),
    or(gt(messages.orderAt, c.orderAt), lt(messages.id, c.id)),
  );
}

/** Stored `unreadCount` never exceeds this — once a conversation hits it the
 * badge reads "99+", so there's no point counting (or storing) further. The
 * count query is bounded by it too, so a huge unread tail is never scanned. */
export const UNREAD_CAP = 100;

/** The unread set: kind-14/15 messages in this account's view of the
 * conversation after `cursor` (or all of them when nothing's been read). */
export function unreadWhere(
  accountPubkey: string,
  conversationKey: string,
  cursor: ReadCursor | null,
) {
  const base = and(
    eq(messages.accountPubkey, accountPubkey),
    eq(messages.conversationKey, conversationKey),
    inArray(messages.kind, [14, 15]),
    eq(messages.deleted, false),
  );
  return cursor ? and(base, unreadAfterCursor(cursor)) : base;
}

/** Count the unread set, capped at {@link UNREAD_CAP} (a `LIMIT`ed subquery, so
 * the scan stops there). `exec` is `db` or a transaction — both share `select`. */
export async function countUnreadCapped(
  exec: Pick<typeof db, 'select'>,
  accountPubkey: string,
  conversationKey: string,
  cursor: ReadCursor | null,
  profile?: PerfSpan | null,
): Promise<number> {
  return profileAsync(profile, 'db.countUnread', async () => {
    return (await unreadTotal(exec, accountPubkey, conversationKey, cursor).get())?.n ?? 0;
  });
}

function unreadTotal(
  exec: Pick<Database, 'select'>,
  accountPubkey: string,
  conversationKey: string,
  cursor: ReadCursor | null,
) {
  const sub = exec
    .select({ one: sql`1`.as('one') })
    .from(messages)
    .where(unreadWhere(accountPubkey, conversationKey, cursor))
    .limit(UNREAD_CAP)
    .as('u');
  return exec.select({ n: count() }).from(sub);
}

/** Advance only for a newly accepted event authored by this conversation’s local identity. */
export async function advanceReadForOwnEvent(
  tx: Database,
  accountPubkey: string,
  conversationKey: string,
  rumor: Rumor,
): Promise<void> {
  const cursor = { orderAt: messageOrderAt(rumor), id: rumor.id };
  const c = conversations;
  await tx
    .update(c)
    .set({
      lastReadAt: rumor.created_at,
      lastReadOrderAt: cursor.orderAt,
      lastReadMessageId: cursor.id,
      unreadCount: sql`(${unreadTotal(tx, accountPubkey, conversationKey, cursor)})`,
    })
    .where(
      and(
        eq(c.accountPubkey, accountPubkey),
        eq(c.conversationKey, conversationKey),
        // A non-timeline event may precede the
        // message that reopens a cleared conversation.
        or(
          isNull(c.lastReadOrderAt),
          lt(c.lastReadOrderAt, cursor.orderAt),
          and(eq(c.lastReadOrderAt, cursor.orderAt), gt(c.lastReadMessageId, cursor.id)),
        ),
      ),
    );
}

/** An event can be newer than the latest timeline message. Never rewind on open. */
export function markReadFields() {
  const c = conversations;
  const advance = or(
    isNull(c.lastReadOrderAt),
    gt(c.lastMessageOrderAt, c.lastReadOrderAt),
    and(eq(c.lastMessageOrderAt, c.lastReadOrderAt), lt(c.lastMessageId, c.lastReadMessageId)),
  );
  return {
    unreadCount: 0,
    lastReadAt: sql`CASE WHEN ${advance} THEN ${c.lastMessageAt} ELSE ${c.lastReadAt} END`,
    lastReadOrderAt: sql`CASE WHEN ${advance} THEN ${c.lastMessageOrderAt} ELSE ${c.lastReadOrderAt} END`,
    lastReadMessageId: sql`CASE WHEN ${advance} THEN ${c.lastMessageId} ELSE ${c.lastReadMessageId} END`,
  };
}

/**
 * Mark every unread message request as read in one set-based update.
 *
 * Each conversation already stores the newest real-message cursor, so copying
 * that cursor avoids one message lookup per request and keeps the work bounded
 * to the rows that actually change. A message stored after this statement runs
 * advances the conversation normally and becomes unread again.
 */
export async function markAllRequestConversationsAsRead(accountPubkey: string): Promise<void> {
  await db
    .update(conversations)
    .set(markReadFields())
    .where(
      and(
        eq(conversations.accountPubkey, accountPubkey),
        eq(conversations.deleted, false),
        eq(conversations.hasReplied, false),
        gt(conversations.unreadCount, 0),
      ),
    );
}

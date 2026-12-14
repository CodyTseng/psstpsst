import { and, desc, eq, sql } from 'drizzle-orm';

import { db } from '@/db/client';
import { conversations, profiles } from '@/db/schema';
import { MAX_GROUP_AVATAR_MEMBERS } from '@/lib/group';

export function inboxFilter(accountPubkey: string, accepted: boolean) {
  return and(
    eq(conversations.accountPubkey, accountPubkey),
    eq(conversations.deleted, false),
    eq(conversations.hasReplied, accepted),
  );
}

export function inboxOrder() {
  return [
    desc(conversations.pinned),
    desc(conversations.updatedOrderAt),
    desc(conversations.conversationKey),
  ];
}

// Match the first FlatList batch. Limit before expanding rosters so a sparse
// inbox never scans every group. Direct peers already travel with the list.
export async function getStartupProfiles(accountPubkey: string) {
  const firstRows = db
    .select({ groupId: conversations.groupId, members: conversations.memberPubkeys })
    .from(conversations)
    .where(inboxFilter(accountPubkey, true))
    .orderBy(...inboxOrder())
    .limit(10);

  return db.select().from(profiles).where(sql`${profiles.pubkey} IN (
    SELECT ${accountPubkey}
    UNION ALL
    SELECT member.value FROM (${firstRows}) AS inbox,
      json_each(inbox.member_pubkeys) AS member
    WHERE inbox.group_id IS NOT NULL AND member.key < ${MAX_GROUP_AVATAR_MEMBERS}
  )`);
}

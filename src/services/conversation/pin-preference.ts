import { and, eq } from 'drizzle-orm';

import type { Database } from '@/db/client';
import { privateListSyncState } from '@/db/schema';
import { PINNED_D } from '@/lib/nostr/pinned-users';

/** A pin may arrive before the group roster or local Nearby identity is known.
 * Only the normal conversation bootstrap can establish those relationships. */
export async function pinnedOnArrival(
  tx: Database,
  accountPubkey: string,
  type: 'h' | 'nearby',
  value: string,
): Promise<boolean> {
  const state = await tx
    .select({ draft: privateListSyncState.draft, snapshot: privateListSyncState.snapshot })
    .from(privateListSyncState)
    .where(
      and(
        eq(privateListSyncState.accountPubkey, accountPubkey),
        eq(privateListSyncState.kind, 30000),
        eq(privateListSyncState.dTag, PINNED_D),
      ),
    )
    .get();
  const tags = state?.draft ?? state?.snapshot?.tags;
  return tags?.some(([name, id]) => name === type && id === value) ?? false;
}

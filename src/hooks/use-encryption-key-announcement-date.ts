import { and, eq } from 'drizzle-orm';

import { db } from '@/db/client';
import { replaceableEvents } from '@/db/schema';
import { useLiveQuery } from '@/db/use-live-query';
import { KIND_ENCRYPTION_KEY_ANNOUNCEMENT } from '@/services/crypto/nip17-gift-wrap';
import { getEncryptionKeyAnnouncementCreatedAt } from '@/services/dm/encryption-key.service';

/** Read the account's signed key announcement without starting a relay query. */
export function useEncryptionKeyAnnouncementDate(
  accountPubkey: string | null,
): number | null | undefined {
  const { data, error, isResolved } = useLiveQuery(
    db
      .select({ event: replaceableEvents.event })
      .from(replaceableEvents)
      .where(
        and(
          eq(replaceableEvents.pubkey, accountPubkey ?? ''),
          eq(replaceableEvents.kind, KIND_ENCRYPTION_KEY_ANNOUNCEMENT),
          eq(replaceableEvents.dTag, ''),
        ),
      )
      .limit(1),
    [accountPubkey],
    { enabled: !!accountPubkey },
  );
  if (isResolved) return getEncryptionKeyAnnouncementCreatedAt(data[0]?.event ?? null);
  return !accountPubkey || error ? null : undefined;
}

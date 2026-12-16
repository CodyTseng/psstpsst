import { and, asc, desc, eq, inArray } from 'drizzle-orm';

import type { db } from '@/db/client';
import { messageDeletions, type Rumor } from '@/db/schema';
import { reactionRetractionTarget } from '@/lib/nostr/reaction-retraction';
import { parseGroupAction } from '@/lib/nostr/group-messaging';
import {
  KIND_CHAT,
  KIND_FILE,
  KIND_MESSAGE_DELETION,
  KIND_REACTION,
} from '@/services/crypto/nip17-gift-wrap';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function isDeletableMessage(kind: number, tags: string[][], isGroup: boolean): boolean {
  return (
    (kind === KIND_CHAT || kind === KIND_FILE) &&
    (!isGroup || parseGroupAction(tags).status !== 'valid')
  );
}

export function canApplyMessageDeletion(
  accountPubkey: string,
  target: { id: string; kind: number; tags: string[][]; senderPubkey: string },
  request: Rumor,
  isGroup: boolean,
): boolean {
  if (target.kind === KIND_REACTION) {
    return (
      request.pubkey === target.senderPubkey && reactionRetractionTarget(request) === target.id
    );
  }
  return (
    !request.tags.some(([key, kind]) => key === 'k' && kind === String(KIND_REACTION)) &&
    isDeletableMessage(target.kind, target.tags, isGroup) &&
    (request.pubkey === accountPubkey || request.pubkey === target.senderPubkey)
  );
}

export function isSelfAddressedMessageDeletion(rumor: Rumor, accountPubkey: string): boolean {
  if (rumor.kind !== KIND_MESSAGE_DELETION || rumor.pubkey !== accountPubkey) return false;
  const recipients = rumor.tags.filter(([key]) => key === 'p');
  return recipients.length === 1 && recipients[0][1] === accountPubkey;
}

// Stored only in the local deletion JSON and backups. It is not part of the
// event hash or wire payload. Older backups used identical self-addressed
// events for user deletions and automatic tombstones for timed messages.
type StoredDeletion = Rumor & { archiveDeletionSource?: 'user' };

export function withUserDeletionSource(rumor: Rumor, accountPubkey: string): StoredDeletion {
  return isSelfAddressedMessageDeletion(rumor, accountPubkey)
    ? { ...rumor, archiveDeletionSource: 'user' }
    : rumor;
}

export function withoutDeletionSource(rumor: StoredDeletion): Rumor {
  if (!('archiveDeletionSource' in rumor)) return rumor;
  const { archiveDeletionSource: _source, ...event } = rumor;
  return event;
}

export function isOwnDeletionEvent(
  rumor: StoredDeletion,
  accountPubkey: string,
  timed: boolean,
): boolean {
  if (rumor.pubkey !== accountPubkey) return false;
  if (rumor.tags.some(([key, value]) => key === 'archive' && value === 'peer-deletion'))
    return false;
  return (
    !timed ||
    !isSelfAddressedMessageDeletion(rumor, accountPubkey) ||
    rumor.archiveDeletionSource === 'user'
  );
}

/** Resolve authenticated requests when their target is accepted for storage. */
export async function resolvePendingMessageDeletions(
  tx: Tx,
  accountPubkey: string,
  rumor: Rumor,
  isGroup: boolean,
  timed = false,
): Promise<{ selfAddressed: boolean; ownDeletion: Rumor | null } | null> {
  const scope = and(
    eq(messageDeletions.accountPubkey, accountPubkey),
    eq(messageDeletions.pendingTargetId, rumor.id),
  );
  const pending = await tx
    .select({ id: messageDeletions.id, rumor: messageDeletions.rumor })
    .from(messageDeletions)
    .where(scope)
    .orderBy(desc(messageDeletions.orderAt), asc(messageDeletions.id));
  const target = { ...rumor, senderPubkey: rumor.pubkey };
  const valid = pending.filter((row) =>
    canApplyMessageDeletion(accountPubkey, target, row.rumor, isGroup),
  );
  const validIds = new Set(valid.map((row) => row.id));
  const invalid = pending.filter((row) => !validIds.has(row.id));
  for (let i = 0; i < invalid.length; i += 250) {
    await tx.delete(messageDeletions).where(
      and(
        scope,
        inArray(
          messageDeletions.id,
          invalid.slice(i, i + 250).map((row) => row.id),
        ),
      ),
    );
  }
  for (let i = 0; i < valid.length; i += 250) {
    await tx
      .update(messageDeletions)
      .set({ pendingTargetId: null })
      .where(
        and(
          scope,
          inArray(
            messageDeletions.id,
            valid.slice(i, i + 250).map((row) => row.id),
          ),
        ),
      );
  }
  return valid.length > 0
    ? {
        ownDeletion:
          valid.find((row) => isOwnDeletionEvent(row.rumor, accountPubkey, timed))?.rumor ?? null,
        selfAddressed: valid.some((row) =>
          isSelfAddressedMessageDeletion(row.rumor, accountPubkey),
        ),
      }
    : null;
}

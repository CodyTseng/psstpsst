import { and, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import type { Event } from 'nostr-tools';

import { db, type Database } from '@/db/client';
import { conversations, privateListSyncState } from '@/db/schema';
import { decodePins, pinId, pinTag, PINNED_D, type PinTag } from '@/lib/nostr/pinned-users';
import { groupConversationKey, isValidGroupId } from '@/lib/nostr/group-messaging';
import {
  canApplyConfigurationEvent,
  retireSupersededPinnedSet,
} from '../relay/configuration-publish.service';
import {
  createPrivateListCacheWriter,
  markPrivateListDirty,
  queuePrivateListPublication,
  readPrivateListState,
} from '../relay/private-list-sync.service';
import type { Signer } from '../signer/signer.interface';

/**
 * Per-conversation preference flags on the `conversations` table.
 *
 * - **`muted`** is synced across the user's own devices as a private kind-30000
 *   set. Its NIP-44-encrypted content uses `p` for direct counterparties and
 *   `h` for raw group ids, so mute membership is never public.
 * - **`pinned`** uses a separate private set with distinct Relay, Nearby and group tags.
 *
 * Both columns stay the local read model (they drive list sorting, the muted
 * unread filter, the row fill).
 */
const KIND_FOLLOW_SET = 30000;
/** d-tag of the private muted set. */
export const MUTED_D = 'psstpsst-muted';
const MUTED_TITLE = 'PsstPsst Muted';
const PINNED_TITLE = 'PsstPsst Pinned';

/** Stable keys and identity kind for every muted conversation. */
async function collectMutedConversations(
  accountPubkey: string,
  tx: Database,
): Promise<{ conversationKey: string; groupId: string | null }[]> {
  const rows = await tx
    .select({
      conversationKey: conversations.conversationKey,
      groupId: conversations.groupId,
    })
    .from(conversations)
    .where(and(eq(conversations.accountPubkey, accountPubkey), eq(conversations.muted, true)));
  return rows;
}

function queueMutedSet(accountPubkey: string, signer?: Signer): void {
  queuePrivateListPublication({
    accountPubkey,
    dTag: MUTED_D,
    title: MUTED_TITLE,
    signer,
    readTags: async (tx) =>
      (await collectMutedConversations(accountPubkey, tx)).map((item) =>
        item.groupId != null ? ['h', item.groupId] : ['p', item.conversationKey],
      ),
  });
}

/** Set a conversation's mute flag locally, then re-publish the muted set. */
export async function setConversationMuted(
  accountPubkey: string,
  conversationKey: string,
  muted: boolean,
  opts: { signer?: Signer; existingOnly?: boolean } = {},
): Promise<void> {
  await db.transaction(async (tx) => {
    await markPrivateListDirty(accountPubkey, MUTED_D, tx);
    if (muted && !opts.existingOnly) {
      const now = Math.floor(Date.now() / 1000);
      await tx
        .insert(conversations)
        .values({
          accountPubkey,
          conversationKey,
          createdAt: now,
          createdOrderAt: now * 1000,
          updatedAt: now,
          updatedOrderAt: now * 1000,
          lastMessageAt: null,
          deleted: true,
          muted: true,
        })
        .onConflictDoUpdate({
          target: [conversations.accountPubkey, conversations.conversationKey],
          set: { muted: true },
        });
    } else {
      await tx
        .update(conversations)
        .set({ muted })
        .where(
          and(
            eq(conversations.accountPubkey, accountPubkey),
            eq(conversations.conversationKey, conversationKey),
          ),
        );
    }
  });
  queueMutedSet(accountPubkey, opts.signer);
}

const pinColumns = {
  conversationKey: conversations.conversationKey,
  deliveryKind: conversations.deliveryKind,
  groupId: conversations.groupId,
};

async function readPinnedRows(accountPubkey: string, tx: Database) {
  const rows = await tx
    .select(pinColumns)
    .from(conversations)
    .where(and(eq(conversations.accountPubkey, accountPubkey), eq(conversations.pinned, true)))
    .orderBy(conversations.conversationKey);
  return rows.flatMap((row) => {
    const tag = pinTag(row);
    return tag ? [{ key: row.conversationKey, tag }] : [];
  });
}

async function readPinnedTags(accountPubkey: string, tx: Database) {
  return (await readPinnedRows(accountPubkey, tx)).map(({ tag }) => tag);
}

export async function hasLegacyPinnedUsers(accountPubkey: string): Promise<boolean> {
  return db.transaction(
    async (tx) =>
      !(await readPrivateListState(accountPubkey, PINNED_D, tx)) &&
      (await readPinnedTags(accountPubkey, tx)).length > 0,
  );
}

const incomingPins = createPrivateListCacheWriter(async (accountPubkey) => {
  const state = await readPrivateListState(accountPubkey, PINNED_D, db);
  if (state?.dirty) queuePinnedSet(accountPubkey);
});
export const cachePinnedEvent = incomingPins.cache;

export function queuePinnedSet(
  accountPubkey: string,
  signer?: Signer,
  seedWhenAbsent = false,
): void {
  queuePrivateListPublication({
    accountPubkey,
    dTag: PINNED_D,
    title: PINNED_TITLE,
    signer,
    seedWhenAbsent,
    retainSnapshot: true,
    pendingCacheWrite: () => incomingPins.pending(accountPubkey),
    reconcileCachedEvent: (event, signer) => reconcilePins(accountPubkey, event, signer),
    validateTags: (tags) => {
      const pins = decodePins(tags);
      if (!pins) throw new Error('Invalid pinned conversation snapshot');
      return [...pins.values()].sort(([a, x], [b, y]) => {
        if (a !== b) return a < b ? 1 : -1;
        return x < y ? -1 : x > y ? 1 : 0;
      });
    },
    readTags: (tx) => readPinnedTags(accountPubkey, tx),
  });
}

/** Update inbox ordering immediately and queue the private set if needed. */
export async function setConversationPinned(
  accountPubkey: string,
  conversationKey: string,
  pinned: boolean,
): Promise<void> {
  const shouldPublish = await db.transaction(async (tx) => {
    const state = await readPrivateListState(accountPubkey, PINNED_D, tx);
    // Keep the pre-edit membership so even an initial unpin can be replayed
    // without reviving other device-only pins when a remote list arrives.
    const initialTags = !state ? await readPinnedTags(accountPubkey, tx) : undefined;
    const [row] = await tx
      .update(conversations)
      .set({ pinned })
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.conversationKey, conversationKey),
          eq(conversations.pinned, !pinned),
        ),
      )
      .returning(pinColumns);
    const tag = row && pinTag(row);
    if (!tag) return false;

    // Preserve remote pins for conversations that have not arrived on this device.
    const pins = decodePins(state?.draft ?? state?.snapshot?.tags ?? initialTags);
    if (!pins) throw new Error('Invalid pinned conversation snapshot');
    if (pinned) pins.set(pinId(tag), tag);
    else pins.delete(pinId(tag));
    await markPrivateListDirty(
      accountPubkey,
      PINNED_D,
      tx,
      KIND_FOLLOW_SET,
      [...pins.values()],
      initialTags,
    );
    return true;
  });
  if (shouldPublish) queuePinnedSet(accountPubkey);
}

export async function applyPinnedEvent(
  accountPubkey: string,
  event: Event | null,
  signer: Signer,
): Promise<void> {
  await reconcilePins(accountPubkey, event, signer, true);
}

async function reconcilePins(
  accountPubkey: string,
  event: Event | null,
  signer: Signer,
  resumePublication = false,
): Promise<void> {
  if (
    !event ||
    event.pubkey !== accountPubkey ||
    event.kind !== KIND_FOLLOW_SET ||
    event.tags.find(([name]) => name === 'd')?.[1] !== PINNED_D ||
    !signer.nip44Decrypt
  )
    return;
  if (!(await canApplyConfigurationEvent(accountPubkey, KIND_FOLLOW_SET, PINNED_D, event))) return;

  let remote: Map<string, PinTag> | null;
  try {
    remote = decodePins(JSON.parse(await signer.nip44Decrypt(accountPubkey, event.content)));
  } catch {
    return;
  }
  if (!remote) return;

  const dirty = await db.transaction(async (tx) => {
    if (!(await canApplyConfigurationEvent(accountPubkey, KIND_FOLLOW_SET, PINNED_D, event, tx)))
      return false;
    await retireSupersededPinnedSet(accountPubkey, event, tx);
    const state = await readPrivateListState(accountPubkey, PINNED_D, tx);
    if (state?.snapshot?.eventId === event.id) return false;
    const local = await readPinnedRows(accountPubkey, tx);
    const snapshot = { eventId: event.id, tags: [...remote.values()] };
    let draft: PinTag[] | null = null;
    if (state?.dirty) {
      const base = decodePins(state.snapshot?.tags);
      const edited = decodePins(state.draft);
      if (!base || !edited) throw new Error('Invalid pinned conversation draft');
      // Replay only local changes. Unchanged entries take their remote value.
      let changed = false;
      for (const id of base.keys()) {
        if (!edited.has(id) && remote.delete(id)) changed = true;
      }
      for (const [id, tag] of edited) {
        if (!base.has(id) && !remote.has(id)) {
          remote.set(id, tag);
          changed = true;
        }
      }
      if (changed) draft = [...remote.values()];
    }
    const next = {
      eventId: event.id,
      snapshot,
      revision: (state?.revision ?? 0) + 1,
      dirty: draft !== null,
      draft,
    };
    await tx
      .insert(privateListSyncState)
      .values({ accountPubkey, kind: KIND_FOLLOW_SET, dTag: PINNED_D, ...next })
      .onConflictDoUpdate({
        target: [
          privateListSyncState.accountPubkey,
          privateListSyncState.kind,
          privateListSyncState.dTag,
        ],
        set: next,
      });

    const toClear: string[] = [];
    for (const { key, tag } of local) {
      if (!remote.delete(pinId(tag))) toClear.push(key);
    }
    await updatePins(tx, accountPubkey, toClear, false);
    const direct: string[] = [];
    const nearby: string[] = [];
    const groups: string[] = [];
    for (const [type, value] of remote.values()) {
      if (type === 'h') groups.push(groupConversationKey(value));
      else if (type === 'nearby') nearby.push(value);
      else direct.push(value);
    }
    await updatePins(tx, accountPubkey, nearby, true, 'nearby');
    await updatePins(tx, accountPubkey, groups, true, 'h');

    const now = Math.floor(Date.now() / 1000);
    for (let offset = 0; offset < direct.length; offset += 100) {
      await tx
        .insert(conversations)
        .values(
          direct.slice(offset, offset + 100).map((conversationKey) => ({
            accountPubkey,
            conversationKey,
            pinned: true,
            deleted: true,
            createdAt: now,
            createdOrderAt: now * 1000,
            updatedAt: now,
            updatedOrderAt: now * 1000,
          })),
        )
        .onConflictDoUpdate({
          target: [conversations.accountPubkey, conversations.conversationKey],
          set: { pinned: true },
          setWhere: and(eq(conversations.deliveryKind, 'relay'), isNull(conversations.groupId)),
        });
    }
    return next.dirty;
  });
  if (dirty && resumePublication) queuePinnedSet(accountPubkey, signer);
}

async function updatePins(
  tx: Database,
  accountPubkey: string,
  keys: string[],
  pinned: boolean,
  type?: 'nearby' | 'h',
) {
  for (let offset = 0; offset < keys.length; offset += 100) {
    await tx
      .update(conversations)
      .set({ pinned })
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          inArray(conversations.conversationKey, keys.slice(offset, offset + 100)),
          type && eq(conversations.deliveryKind, type === 'nearby' ? 'proximity' : 'relay'),
          type === 'nearby'
            ? isNull(conversations.groupId)
            : type === 'h'
              ? isNotNull(conversations.groupId)
              : undefined,
        ),
      );
  }
}

/** Resolve legacy hashes only against this account's known raw group ids.
 * If any id is unavailable, leave the old snapshot intact and retry on sync. */
async function migrateMutedTags(
  accountPubkey: string,
  tags: string[][],
): Promise<string[][] | null> {
  const legacyKeys = [...new Set(tags.filter((tag) => tag[0] === 'g').map((tag) => tag[1]))];
  if (!legacyKeys.length) return tags;
  const groupIds = new Map<string, string>();
  // Bound SQLite parameters; migration never scans message history.
  for (let offset = 0; offset < legacyKeys.length; offset += 400) {
    const rows = await db
      .select({
        conversationKey: conversations.conversationKey,
        groupId: conversations.groupId,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          inArray(conversations.conversationKey, legacyKeys.slice(offset, offset + 400)),
        ),
      );
    for (const row of rows) {
      if (isValidGroupId(row.groupId)) groupIds.set(row.conversationKey, row.groupId);
    }
  }
  if (legacyKeys.some((key) => !groupIds.has(key))) return null;
  return tags.map((tag) => (tag[0] === 'g' ? ['h', groupIds.get(tag[1])!, ...tag.slice(2)] : tag));
}

/**
 * Apply a muted-set event read from the replaceable-events cache to the local
 * conversation rows: true for members, false for the rest. Pending local work
 * and the latest cache guard against delayed relay echoes after decryption.
 * A missing or undecryptable event leaves local state
 * untouched (no wipe on a miss). Called by `syncPersonalConfigs` after it has
 * loaded the current snapshot. Legacy g tags are converted to h before
 * reconciliation and re-published as a newer encrypted event.
 */
export async function applyMutedEvent(
  accountPubkey: string,
  event: Event | null,
  signer: Signer,
): Promise<void> {
  if (!event || !signer.nip44Decrypt) return;
  if (!(await canApplyConfigurationEvent(accountPubkey, KIND_FOLLOW_SET, MUTED_D, event))) return;
  let directKeys: string[];
  let groupKeys: string[];
  let privateTags: string[][];
  let migrated: boolean;
  try {
    const json = await signer.nip44Decrypt(accountPubkey, event.content);
    const decoded: unknown = JSON.parse(json);
    if (
      !Array.isArray(decoded) ||
      decoded.some((tag) => !Array.isArray(tag) || tag.some((part) => typeof part !== 'string'))
    )
      return;
    const tags = decoded as string[][];
    migrated = tags.some((tag) => tag[0] === 'g');
    const converted = await migrateMutedTags(accountPubkey, tags);
    if (!converted) return;
    privateTags = converted;
    directKeys = privateTags.filter((tag) => tag[0] === 'p' && tag[1]).map((tag) => tag[1]);
    groupKeys = privateTags
      .filter((tag) => tag[0] === 'h' && isValidGroupId(tag[1]))
      .map((tag) => groupConversationKey(tag[1]));
  } catch {
    return; // undecryptable / malformed — leave local state untouched
  }
  // Only p values are conversation keys; h values become hashed local keys.
  const keys = Array.from(new Set([...directKeys, ...groupKeys]));
  const applied = await db.transaction(async (tx) => {
    if (!(await canApplyConfigurationEvent(accountPubkey, KIND_FOLLOW_SET, MUTED_D, event, tx)))
      return false;
    // Clear mute on every row not in the remote set (an empty set clears all).
    await tx
      .update(conversations)
      .set({ muted: false })
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          keys.length ? notInArray(conversations.conversationKey, keys) : undefined,
        ),
      )
      .run();
    if (directKeys.length > 0) {
      const now = Math.floor(Date.now() / 1000);
      await tx
        .insert(conversations)
        .values(
          [...new Set(directKeys)].map((conversationKey) => ({
            accountPubkey,
            conversationKey,
            createdAt: now,
            createdOrderAt: now * 1000,
            updatedAt: now,
            updatedOrderAt: now * 1000,
            lastMessageAt: null,
            deleted: true,
            muted: true,
          })),
        )
        .onConflictDoUpdate({
          target: [conversations.accountPubkey, conversations.conversationKey],
          set: { muted: true },
        })
        .run();
    }
    if (groupKeys.length > 0) {
      await tx
        .update(conversations)
        .set({ muted: true })
        .where(
          and(
            eq(conversations.accountPubkey, accountPubkey),
            inArray(conversations.conversationKey, [...new Set(groupKeys)]),
          ),
        )
        .run();
    }
    if (migrated) await markPrivateListDirty(accountPubkey, MUTED_D, tx);
    return true;
  });
  if (applied && migrated) {
    // Converted tags are already plaintext; their publication is independent of
    // reconciliation. Subsequent user edits read the current local mute model.
    queuePrivateListPublication({
      accountPubkey,
      dTag: MUTED_D,
      title: MUTED_TITLE,
      signer,
      readTags: async () => privateTags,
      eventTags: event.tags,
      sourceEventId: event.id,
    });
  }
}

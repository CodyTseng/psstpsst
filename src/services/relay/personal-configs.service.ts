import { applyFavoritesEvent, queueFavoritesPublication } from '../explore/favorites';
import { MY_APPS_D, KIND_APP_FAVORITES } from '../explore/favorites-protocol';
import type { Event } from 'nostr-tools';

import { KIND_USER_EMOJI_LIST } from '@/lib/nostr/custom-emoji';
import {
  MESSAGE_EXPIRY_SETTINGS_D,
  MESSAGE_EXPIRY_SETTINGS_KIND,
} from '@/lib/nostr/disappearing-message';
import { PINNED_D } from '@/lib/nostr/pinned-users';

import { buildSigner } from '../account/account.service';
import {
  applyContactsEvent,
  CONTACTS_D,
  migrateLocalSavedGroups,
} from '../contact/contact.service';
import {
  applyMutedEvent,
  applyPinnedEvent,
  hasLegacyPinnedUsers,
  MUTED_D,
  queuePinnedSet,
} from '../conversation/conversation-prefs.service';
import { applyMessageExpirySettingsEvent } from '../conversation/message-expiry-sync';
import { applyBlockedEvent, BLOCKED_D } from '../dm/block.service';
import { applyUserEmojiListEvent } from '../emoji/custom-emoji.service';
import { applyMediaServersEvent, KIND_BLOSSOM_SERVER_LIST } from '../files/media-server.service';
import type { Signer } from '../signer/signer.interface';
import { loadAccountWriteRelays, ownMetaRelays } from './relay-list.service';
import { relayPool } from './relay-pool';
import {
  ensureReplaceableFresh,
  getReplaceableEvent,
  getReplaceableEvents,
  REPLACEABLE_DEFAULT_TTL_SECONDS,
  storeReplaceableEvent,
  type ReplaceableKey,
} from './replaceable-events.service';

/** NIP-51 follow set for private account lists. */
const KIND_FOLLOW_SET = 30000;

async function syncPinnedUsers(
  accountPubkey: string,
  event: Event | null,
  signer: Signer,
): Promise<void> {
  let seedWhenAbsent = false;
  if (!event && (await hasLegacyPinnedUsers(accountPubkey))) {
    const relays = await ownMetaRelays(accountPubkey);
    // The shared refresh may cache a miss after only one relay settles.
    // Legacy pins can seed the list only after every publication target
    // confirms the end of stored results on the wire.
    const key = { pubkey: accountPubkey, kind: KIND_FOLLOW_SET, dTag: PINNED_D };
    const remote = await relayPool
      .query({
        label: 'pinned-users-bootstrap',
        relays,
        filters: [{ authors: [accountPubkey], kinds: [KIND_FOLLOW_SET], '#d': [PINNED_D] }],
        signAuth: (template) => signer.signEvent(template),
        onComplete: ({ relays: results }) => {
          seedWhenAbsent =
            results.length > 0 &&
            results.length === relays.length &&
            results.every(({ status, reason }) => status === 'eose' && reason === undefined);
        },
      })
      .catch(() => [] as Event[]);
    for (const candidate of remote) {
      if (
        candidate.pubkey === accountPubkey &&
        candidate.kind === KIND_FOLLOW_SET &&
        candidate.tags.find(([name]) => name === 'd')?.[1] === PINNED_D
      ) {
        await storeReplaceableEvent(candidate);
      }
    }
    event = await getReplaceableEvent(key);
  }
  await applyPinnedEvent(accountPubkey, event, signer);
  queuePinnedSet(accountPubkey, signer, seedWhenAbsent && !event);
}

/**
 * One-shot sync of the account's personal configuration lists: preferred emojis
 * (kind 10030), Blossom media servers (kind 10063), the private NIP-51
 * account lists (kind 30000, including saved groups and pinned conversations). Local legacy
 * saved-group rows are migrated without fetching their old coordinate. All keys
 * share one relay set, so a stale batch goes out as a single multi-filter REQ
 * and a fully fresh cache costs zero network. After the freshness pass the
 * stored events are dispatched to each domain reconciler. Best-effort: safe to
 * call on app start / tab focus, fire-and-forget.
 */
export async function syncPersonalConfigs(accountPubkey: string): Promise<void> {
  const keys: ReplaceableKey[] = [
    { pubkey: accountPubkey, kind: KIND_APP_FAVORITES, dTag: MY_APPS_D },
    { pubkey: accountPubkey, kind: KIND_USER_EMOJI_LIST },
    { pubkey: accountPubkey, kind: KIND_BLOSSOM_SERVER_LIST },
    { pubkey: accountPubkey, kind: KIND_FOLLOW_SET, dTag: MUTED_D },
    { pubkey: accountPubkey, kind: KIND_FOLLOW_SET, dTag: CONTACTS_D },
    { pubkey: accountPubkey, kind: KIND_FOLLOW_SET, dTag: BLOCKED_D },
    { pubkey: accountPubkey, kind: KIND_FOLLOW_SET, dTag: PINNED_D },
    { pubkey: accountPubkey, kind: MESSAGE_EXPIRY_SETTINGS_KIND, dTag: MESSAGE_EXPIRY_SETTINGS_D },
  ];
  // The private sets need the account's decryption key; without it (unknown
  // account, or a remote signer mid-teardown) skip them but still apply the
  // public lists.
  const signer: Signer | null = await buildSigner(accountPubkey).catch(() => null);
  if (signer) {
    // Migration decryption/signing is independent of normal configuration sync.
    setTimeout(() => {
      void migrateLocalSavedGroups(accountPubkey, signer).catch(() => {});
    }, 0);
  }

  const relays = await loadAccountWriteRelays(accountPubkey);
  await ensureReplaceableFresh(keys, {
    ttlSeconds: REPLACEABLE_DEFAULT_TTL_SECONDS,
    relays,
    ...(signer
      ? {
          query: (urls, filters) =>
            relayPool.query({
              label: 'personal-configs',
              relays: urls,
              filters,
              signAuth: (template) => signer.signEvent(template),
            }),
        }
      : {}),
  });

  const [favorites, userEmojiList, mediaServers, muted, contacts, blocked, pinned, expiry] =
    await getReplaceableEvents(keys);

  await Promise.all([
    applyMediaServersEvent(accountPubkey, mediaServers),
    applyUserEmojiListEvent(accountPubkey, userEmojiList),
    ...(signer
      ? [
          applyFavoritesEvent(accountPubkey, favorites, signer),
          applyMutedEvent(accountPubkey, muted, signer),
          applyContactsEvent(accountPubkey, contacts, signer),
          applyBlockedEvent(accountPubkey, blocked, signer),
          syncPinnedUsers(accountPubkey, pinned, signer),
          applyMessageExpirySettingsEvent(accountPubkey, expiry, signer),
        ]
      : []),
  ]);
  if (signer) queueFavoritesPublication(accountPubkey, signer);
}

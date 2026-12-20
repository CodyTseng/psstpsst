import type { Event } from 'nostr-tools';

import { KIND_DM_RELAY_LIST, KIND_ENCRYPTION_KEY_ANNOUNCEMENT } from '../crypto/nip17-gift-wrap';
import { queryEncryptionKeyAnnouncement } from '../dm/encryption-key.service';
import { preparePeerEncryptionKey } from '../dm/peer-encryption-key.service';
import { refreshMediaServerList } from '../files/media-server.service';
import {
  applyOwnDmRelayListEvent,
  fetchDmRelays,
  loadLocalWriteRelays,
  ownKeyAnnouncementRelays,
} from '../relay/relay-list.service';
import { refreshPeerOutbox } from '../relay/relay-router';
import { getReplaceableEvent, storeReplaceableEvent } from '../relay/replaceable-events.service';
import { fetchCommandDeclarations } from './command-discovery.service';
import { refreshProfiles } from './profile.service';

type OwnProfile = {
  isCurrent: () => boolean;
  onRoutingChanged: () => void;
  onKeyAnnouncement: (event: Event) => void;
};
const inflight = new Map<string, Promise<void>>();

/** Refresh on profile focus, sharing overlapping visits to the same author. */
export function refreshProfileMetadata(pubkey: string, own?: OwnProfile): Promise<void> {
  const key = own ? `self:${pubkey}` : pubkey;
  const active = inflight.get(key);
  if (active) return active;

  const task = refresh(pubkey, own).finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}

async function refresh(pubkey: string, own?: OwnProfile): Promise<void> {
  // A later self-subscription echo will see the already stored event and skip
  // notification. Compare effective routes here, including pending local edits.
  const before = own ? await loadLocalWriteRelays(pubkey).catch(() => null) : null;
  await refreshPeerOutbox(pubkey).catch(() => undefined);
  await Promise.allSettled([
    refreshProfiles([pubkey]),
    // Key announcements can exist only on the newly discovered inbox.
    refreshRouting(pubkey, own, before).then(() => refreshEncryptionKey(pubkey, own)),
    refreshMediaServerList(pubkey, own?.isCurrent),
    fetchCommandDeclarations([pubkey], [], { force: true }),
  ]);
}

async function refreshRouting(
  pubkey: string,
  own: OwnProfile | undefined,
  before: string[] | null,
) {
  const inboxChanged = await refreshInbox(pubkey, own).catch(() => false);
  if (!own?.isCurrent()) return;
  const after = before && (await loadLocalWriteRelays(pubkey).catch(() => null));
  if (
    (inboxChanged || (before && after && before.join('\n') !== after.join('\n'))) &&
    own.isCurrent()
  ) {
    own.onRoutingChanged();
  }
}

async function refreshInbox(pubkey: string, own?: OwnProfile): Promise<boolean> {
  await fetchDmRelays({ pubkey, force: true });
  if (!own?.isCurrent()) return false;
  const inbox = await getReplaceableEvent({ pubkey, kind: KIND_DM_RELAY_LIST });
  return inbox ? applyOwnDmRelayListEvent(pubkey, inbox, own.isCurrent) : false;
}

async function refreshEncryptionKey(pubkey: string, own?: OwnProfile) {
  if (!own) {
    await preparePeerEncryptionKey({ peerPubkey: pubkey, forcePublicRefresh: true });
    return;
  }
  if (!own.isCurrent()) return;
  const relays = await ownKeyAnnouncementRelays(pubkey);
  const kind = KIND_ENCRYPTION_KEY_ANNOUNCEMENT;
  const event = await queryEncryptionKeyAnnouncement(pubkey, relays);
  if (!event || !own.isCurrent()) return;
  await storeReplaceableEvent(event);
  const latest = await getReplaceableEvent({ pubkey, kind });
  if (latest && latest.id === event.id && own.isCurrent()) own.onKeyAnnouncement(latest);
}

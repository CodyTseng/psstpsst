import { isNewerEvent } from '@/lib/nostr/event-version';
import { platform } from '@/platform';
import { getAccount, setAccountEncryptionPubkey } from '@/services/account/account.service';
import { KIND_ENCRYPTION_KEY_ANNOUNCEMENT } from '@/services/crypto/nip17-gift-wrap';
import { dmService } from '@/services/dm/dm.service';
import {
  generateEncryptionKeypair,
  getEncryptionKeyAnnouncementCreatedAt,
  getEncryptionPubkeyFromEvent,
  loadEncryptionKeypair,
  type EncryptionKeypair,
  publishEncryptionKeyAnnouncement,
} from '@/services/dm/encryption-key.service';
import type { Signer } from '@/services/signer/signer.interface';
import {
  beginMessagingSendPreparation,
  completeMessagingSendPreparation,
  failMessagingSendPreparation,
} from '@/services/dm/messaging-send-readiness';
import { getReplaceableEvent } from '@/services/relay/replaceable-events.service';
import { loadAccountDmRelays, ownKeyAnnouncementRelays } from '@/services/relay/relay-list.service';
import { selfEventStream } from '@/services/self-events/self-event-stream.service';
import { createSigner } from '@/services/signer/signer-factory';
import { relayMessageOutbox } from './relay-message-outbox';

import { getKeyRotationIntervalDays } from './encryption-key-rotation-prefs';

const SECONDS_PER_DAY = 24 * 60 * 60;
const DAILY_CHECK_MS = SECONDS_PER_DAY * 1000;
const DEFERRED_CHECK_MS = 60_000;

type RotationContext = {
  accountPubkey: string;
  signer: Signer;
  dmRelays: string[];
  announcementRelays: string[];
  signal?: AbortSignal;
};

const rotationsInFlight = new Map<string, Promise<EncryptionKeypair>>();

/** Replace the current encryption key, announce it, then restore the live DM
 * stream when this account owned one before the rotation. Older keys remain in
 * the bounded key list so messages sent through a stale peer cache can still be
 * read during the transition. */
async function performRotation({
  accountPubkey,
  signer,
  dmRelays,
  announcementRelays,
  signal,
}: RotationContext): Promise<EncryptionKeypair> {
  if (signal?.aborted) throw new Error('Messaging session is no longer active.');
  const shouldRestoreLiveStream = dmService.getAccountPubkey() === accountPubkey;
  if (shouldRestoreLiveStream) beginMessagingSendPreparation(accountPubkey);
  dmService.destroy();

  let keypair: EncryptionKeypair | null = null;
  try {
    keypair = await generateEncryptionKeypair(accountPubkey);
    await setAccountEncryptionPubkey(accountPubkey, keypair.pubkey);
    await publishEncryptionKeyAnnouncement({
      signer,
      encryptionPubkey: keypair.pubkey,
      relays: announcementRelays,
    });
    return keypair;
  } finally {
    // A local key is persisted before publication so it is never announced
    // without being held. Even if publication fails, restore the stream with
    // that new current key; startup reconciliation will retry the announcement.
    if (shouldRestoreLiveStream && !signal?.aborted) {
      try {
        await dmService.init({ accountPubkey, dmRelays, abort: signal });
        if (!signal?.aborted) completeMessagingSendPreparation(accountPubkey);
      } catch (error) {
        if (!signal?.aborted) failMessagingSendPreparation(accountPubkey, error);
        throw error;
      }
    }
  }
}

/** Coalesce overlapping startup/manual requests on one device so two callers
 * can never generate and announce two successive keys for the same account. */
export function rotateEncryptionKey(context: RotationContext): Promise<EncryptionKeypair> {
  const existing = rotationsInFlight.get(context.accountPubkey);
  if (existing) return existing;

  const rotation = performRotation(context);
  rotationsInFlight.set(context.accountPubkey, rotation);
  const clear = () => {
    if (rotationsInFlight.get(context.accountPubkey) === rotation) {
      rotationsInFlight.delete(context.accountPubkey);
    }
  };
  void rotation.then(clear, clear);
  return rotation;
}

type RotationCheck = Pick<RotationContext, 'accountPubkey' | 'signal'> & {
  now?: number;
  canRotate?: () => boolean;
  prepare: () => Promise<Pick<RotationContext, 'signer' | 'dmRelays' | 'announcementRelays'>>;
};

/** Check the signed announcement before preparing a signer or rotating. */
export async function rotateEncryptionKeyIfDue({
  accountPubkey,
  signal,
  now,
  canRotate = () => true,
  prepare,
}: RotationCheck): Promise<boolean> {
  const isCurrent = () => !signal?.aborted && dmService.getAccountPubkey() === accountPubkey;
  const isDue = async () => {
    const intervalDays = await getKeyRotationIntervalDays(accountPubkey);
    if (intervalDays === null || !isCurrent()) return false;
    const [currentKey, cached] = await Promise.all([
      loadEncryptionKeypair(accountPubkey),
      getReplaceableEvent({ pubkey: accountPubkey, kind: KIND_ENCRYPTION_KEY_ANNOUNCEMENT }),
    ]);
    if (!isCurrent() || !currentKey) return false;
    // A just-received declaration may still be getting written to the cache.
    const live = dmService.getLatestKeyAnnouncement();
    const announcement = live && (!cached || isNewerEvent(live, cached)) ? live : cached;
    if (!announcement || getEncryptionPubkeyFromEvent(announcement) !== currentKey.pubkey)
      return false;
    const createdAt = getEncryptionKeyAnnouncementCreatedAt(announcement);
    return (
      createdAt !== null &&
      (now ?? Math.floor(Date.now() / 1000)) - createdAt >= intervalDays * SECONDS_PER_DAY
    );
  };
  if (!(await isDue()) || !canRotate()) return false;
  const context = await prepare();
  try {
    if (!(await isDue()) || !isCurrent() || !canRotate()) return false;
    await rotateEncryptionKey({ accountPubkey, signal, ...context });
    return true;
  } finally {
    try {
      await context.signer.destroy?.();
    } catch {
      /* The rotation has settled. */
    }
  }
}

/** Try once on foreground entry, then daily while active. A due key awaiting
 * a live relay or an idle outbox is retried sooner within the same session. */
export function startEncryptionKeyRotationChecks(accountPubkey: string, signal: AbortSignal): void {
  if (signal.aborted) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  const isActive = () => !signal.aborted && platform.appState.currentState() === 'active';
  const run = async () => {
    clearTimeout(timer);
    if (!isActive() || running) return;
    running = true;
    let deferred = false;
    try {
      await rotateEncryptionKeyIfDue({
        accountPubkey,
        signal,
        canRotate: () => {
          const ready =
            isActive() &&
            selfEventStream.hasCaughtUpKeyAnnouncement(accountPubkey) &&
            !relayMessageOutbox.isSending(accountPubkey);
          deferred = !ready;
          return ready;
        },
        prepare: async () => {
          const [account, dmRelays, announcementRelays] = await Promise.all([
            getAccount(accountPubkey),
            loadAccountDmRelays(accountPubkey),
            ownKeyAnnouncementRelays(accountPubkey),
          ]);
          if (!account || signal.aborted) throw new Error('Messaging session is no longer active.');
          const signer = await createSigner({
            accountPubkey,
            signerType: account.signerType,
            signerPayload: account.signerPayload,
          });
          return { signer, dmRelays, announcementRelays };
        },
      });
    } catch (error) {
      if (!signal.aborted) console.warn('[dm] Automatic encryption key rotation failed.', error);
    } finally {
      running = false;
      if (isActive()) timer = setTimeout(run, deferred ? DEFERRED_CHECK_MS : DAILY_CHECK_MS);
    }
  };
  const unsubscribe = platform.appState.addChangeListener((state) => {
    if (state === 'active') void run();
    else clearTimeout(timer);
  });
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
      unsubscribe();
    },
    { once: true },
  );
  void run();
}

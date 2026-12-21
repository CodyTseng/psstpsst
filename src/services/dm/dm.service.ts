import { notificationEvents } from '@/db/schema/notification-events';
import {
  recordNotificationEvent,
  type NotificationConversationState,
} from '@/services/notifications/notification-events.service';
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Event, EventTemplate } from 'nostr-tools';

import { db } from '@/db/client';
import {
  contacts,
  conversations,
  messages,
  messageDeletions,
  messageDeliveryCopies,
  messageMedia,
  outbox,
  peerDmInfo,
  pendingGroupRumors,
  relayOutboxJobs,
} from '@/db/schema';
import type { Rumor } from '@/db/schema/types';
import { platform } from '@/platform';
import { IS_IOS } from '@/lib/platform';
import { deriveConversationKey } from '@/lib/nostr/conversation-key';
import { normalizeRelayUrls } from '@/lib/nostr/relay-url';
import { buildEmojiTag, type CustomEmoji } from '@/lib/nostr/custom-emoji';
import {
  firstGroupId,
  groupConversationKey,
  isValidMemberPubkey,
} from '@/lib/nostr/group-messaging';
import {
  isMessageOrderNewer,
  isRumorTooFarInFuture,
  messageOrderAt,
  withMessageOrderTag,
} from '@/lib/nostr/message-order';
import {
  DISAPPEAR_AFTER_TAG,
  MESSAGE_EXPIRATION_TAG,
  disappearingMessageDuration,
  messageExpiryFields,
  isExpiredMessage,
} from '@/lib/nostr/disappearing-message';
import { normalizeBareNostrUris } from '@/lib/nostr/normalize-content';
import { createPerfSpan, profileAsync, profileSync, type PerfSpan } from '@/lib/perf/profiler';
import { reactionRetractionTarget } from '@/lib/nostr/reaction-retraction';
import { getPTags, getReplyToId, getSubject } from '@/lib/nostr/tags';

import {
  buildRumor,
  hasPlausibleGiftWrapLength,
  KIND_CHAT,
  KIND_FILE,
  KIND_GIFT_WRAP,
  KIND_ENCRYPTION_KEY_ANNOUNCEMENT,
  KIND_KEY_TRANSFER,
  KIND_REACTION,
  KIND_MESSAGE_DELETION,
  unwrapGiftWrapForAccount,
  type GiftWrapUnwrapOutcome,
  type SignSeal,
} from '../crypto/nip17-gift-wrap';
import { nextRumorTimestamp, rumorTimestampFromOrderAt, type RumorTimestamp } from './rumor-clock';
import {
  canApplyMessageDeletion,
  isDeletableMessage,
  isOwnDeletionEvent,
  isSelfAddressedMessageDeletion,
  resolvePendingMessageDeletions,
  withUserDeletionSource,
} from './message-deletions';
import { buildSigner } from '../account/account.service';
import { canReceiveForAccount } from '../account/account-receive-guard';
import { recordAttachmentMedia, recordEmbeddedMedia } from '../files/media-index.service';
import { deleteConversationAttachments } from '../files/file-attachment.service';
import { queueConversationAttachmentCleanup } from '../files/attachment-index.service';
import {
  loadAccountDmRelays,
  loadLocalWriteRelays,
  ownKeyTransferRelays,
} from '../relay/relay-list.service';
import { relayPool } from '../relay/relay-pool';
import { selfEventStream } from '../self-events/self-event-stream.service';
import { syncStatusStore } from './sync-status';
import type { Signer } from '../signer/signer.interface';
import { isBlocked, loadBlockedIntoCache } from './block.service';

import {
  emitConversationHistoryDeletion,
  emitMessageDeadlines,
  emitMessageDeletion,
  mergeStoredMessageIntoTail,
} from '../conversation/message-tail-cache';
import {
  clearReactionPreviewForDeletedTarget,
  recordReactionPreview,
} from '../conversation/reaction-preview.service';
import {
  advanceReadForOwnEvent,
  countUnreadCapped,
  markReadFields,
  UNREAD_CAP,
  unreadWhere,
} from '../conversation/conversation-read.service';
import { isClearedConversationMessage } from '../conversation/conversation-history';
import { authoredExpirationTags } from '../conversation/message-expiry-preference';
import { subscribeToStoredMessageExpiry } from '../conversation/message-expiry-signal';
import { encryptionKeyWatcher } from './encryption-key-watcher';
import {
  getClientPubkeyFromEvent,
  getEncryptionPubkeyFromEvent,
  getKeySyncRelayHints,
  loadEncryptionKeypair,
  hasEncryptionKey,
  type EncryptionKeypair,
} from './encryption-key.service';
import {
  configureSyncRelays,
  getPendingForwardScan,
  getRelaySyncCursor,
  getProcessedGiftWrapIds,
  isGiftWrapProcessed,
  isSyncRequestProcessed,
  markGiftWrapProcessed,
  markSyncRequestProcessed as persistSyncRequestProcessed,
  peekSyncCursor,
  setBackwardUntil,
  setForwardSince,
  setPendingForwardScan,
} from './sync-store';
import { isActiveConversationVisible, type ConversationPresence } from './active-conversation';
import { receiveSessionStore } from './receive-session';
import { pollRecentGiftWraps } from './notification-poll';
import { readGiftWrapPage } from './gift-wrap-pager';
import {
  isNewerAnnouncement,
  MessagingKeySyncRequiredError,
  resolveMessagingMetadata,
  type MessagingMetadata,
} from './messaging-metadata';
import { relayMessageOutbox } from './relay-message-outbox';
import { groupReceiveService } from '../group/group-receive.service';
import { groupService } from '../group/group.service';
import { isValidKeyAnnouncement } from './encryption-key-announcement';
import { observedPeerKeyService } from './observed-peer-key.service';
import {
  resolvePeerMessagingMetadata,
  resolvePeersMessagingMetadata,
} from './peer-encryption-key.service';

/** Recovery rechecks randomized gift-wrap timestamps with an extra hour of margin. */
const FORWARD_OVERLAP_SECONDS = 2 * 24 * 60 * 60 + 60 * 60; // 2 days + 1h margin
const FOREGROUND_HISTORY_INTERVAL_SECONDS = 15 * 60;
/** `backwardUntil` sentinel meaning history is fully backfilled. */
const BACKFILL_DONE = 0;
const BACKFILL_FAILURE_COUNT = 100;
const BACKFILL_FAILURE_SPAN_SECONDS = 30 * 24 * 60 * 60;

/** One relay's newest-to-oldest pass. Only the boundary second can repeat. */
class BackfillFailures {
  private first: number | null = null;
  private count = 0;
  private second: number | null = null;
  private ids = new Set<string>();
  done = false;

  seen(event: Event): boolean {
    if (this.second !== event.created_at) {
      this.second = event.created_at;
      this.ids.clear();
    }
    if (this.ids.has(event.id)) return true;
    this.ids.add(event.id);
    return false;
  }

  reset() {
    this.first = null;
    this.count = 0;
  }

  observe({ created_at: timestamp, content }: Event, result: GiftWrapUnwrapOutcome) {
    // Once the outer layer opened, nothing inside it can extend a failure run.
    if (result.status !== 'failed' || result.reason === 'inner-invalid') {
      this.reset();
      return;
    }
    if (result.reason !== 'outer-auth-failed') return;
    if (!Number.isSafeInteger(timestamp) || timestamp < 0 || !hasPlausibleGiftWrapLength(content))
      return;
    this.first ??= timestamp;
    this.count++;
    this.done =
      this.count >= BACKFILL_FAILURE_COUNT &&
      this.first - timestamp > BACKFILL_FAILURE_SPAN_SECONDS;
  }
}

type HistoryOptions = { previewSince?: number; backfill?: BackfillFailures };

function yieldToUi(): Promise<void> {
  // There is no frame to protect while backgrounded, and some Android vendors
  // suspend RN timers there. Waiting for setTimeout(0) would strand the live
  // gift-wrap drain after its first message until the app returns.
  if (platform.appState.currentState() !== 'active') return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Cap on the live "which relays delivered this gift wrap" map. Crossing it
 * triggers a prune of entries older than {@link GIFT_WRAP_SEEN_MAX_AGE_MS}.
 * Gift-wrap-only, so live use never approaches it; a big backfill does, and the
 * age prune keeps it bounded. */
const GIFT_WRAP_SEEN_LIMIT = 2000;
/** A gift wrap's source-relay record older than this may be pruned. Generous
 * vs. the seconds-long window in which a peer's relays redeliver a live wrap, so
 * the union for a still-fresh message is never dropped mid-collection. */
const GIFT_WRAP_SEEN_MAX_AGE_MS = 60_000;

/** The read watermark as an `(order_at, id)` cursor — the same key the message
 * list uses. Legacy messages share a second-floor `order_at` and tie on id. */
type ReadCursor = { orderAt: number; id: string };
export type RumorIntake = 'live' | 'recovery' | 'history' | 'archive' | 'local';

export type GiftWrapReceiveContext = {
  accountPubkey: string;
  encryptionKeypair: EncryptionKeypair | null;
  sourceRelays: string[];
  userPresent: boolean;
  activeConversation: { accountPubkey: string; conversationKey: string } | null;
  getCurrentPresence?: () => ConversationPresence;
  isCurrent(): boolean;
};

/** The newer of two cursors, or whichever is non-null. */
function maxCursor(a: ReadCursor | null, b: ReadCursor | null): ReadCursor | null {
  if (!a) return b;
  if (!b) return a;
  // An empty id is a legacy timestamp-only watermark and never wins a tie
  // against a concrete event cursor.
  if (!a.id) return b;
  if (!b.id) return a;
  return isMessageOrderNewer(a, b) ? a : b;
}

const deletionTargetFields = {
  id: messages.id,
  conversationKey: messages.conversationKey,
  senderPubkey: messages.senderPubkey,
  kind: messages.kind,
  tags: messages.tags,
  orderAt: messages.orderAt,
  deleted: messages.deleted,
  disappearAfterSeconds: messages.disappearAfterSeconds,
};

function privateArchiveDeletionRumor(
  accountPubkey: string,
  targetId: string,
  targetKind: number,
  ownDeletion: Rumor | null,
): Rumor {
  const timestamp = ownDeletion
    ? rumorTimestampFromOrderAt(messageOrderAt(ownDeletion))
    : nextRumorTimestamp();
  const marker = buildRumor(
    {
      kind: KIND_MESSAGE_DELETION,
      content: '',
      created_at: timestamp.createdAt,
      tags: withMessageOrderTag(
        [
          ['e', targetId],
          ['k', String(targetKind)],
          ['p', accountPubkey],
          ...(ownDeletion ? [] : [['archive', 'peer-deletion']]),
        ],
        timestamp.millisecond,
      ),
    },
    accountPubkey,
  );
  return ownDeletion ? withUserDeletionSource(marker, accountPubkey) : marker;
}

function scrubbedRumor(rumor: Pick<Rumor, 'id' | 'kind' | 'pubkey' | 'created_at'>): Rumor {
  return {
    id: rumor.id,
    kind: rumor.kind,
    pubkey: rumor.pubkey,
    created_at: rumor.created_at,
    content: '',
    tags: [],
  };
}

type ConversationDeletionBoundary = {
  orderAt: number;
  futureMessages: { id: string; orderAt: number }[];
};

export type SendMessageOpts = {
  accountPubkey: string;
  recipientPubkeys: string[];
  content: string;
  extraTags?: string[][];
  replyToId?: string;
  subject?: string;
  /** Timestamp captured by the UI so the optimistic row and rumor agree. */
  timestamp?: RumorTimestamp;
};

type GroupSendBase = {
  accountPubkey: string;
  conversationKey: string;
  timestamp?: RumorTimestamp;
};

export type SendReactionOpts = {
  accountPubkey: string;
  recipientPubkeys: string[];
  targetMessageId: string;
  emoji: string | CustomEmoji;
};

export type DmServiceListener = {
  onNewMessage?: (rumor: Rumor) => void;
};

export class DmService {
  private accountPubkey: string | null = null;
  /** Current public metadata for sending; the vault owns all retained keys. */
  private encryptionKeypair: EncryptionKeypair | null = null;
  private dmRelays: string[] = [];
  /** Own DM ∪ write relays for 4454/4455 multi-device key transfer. */
  private keyTransferRelays: string[] = [];
  private dmLiveSubUnsub: (() => void) | null = null;
  /** Pending debounce for rebuilding every REQ after another device changed
   * our own 10002/10050 relay lists (see `scheduleRelayListReinit`). */
  private relayListReinitTimer: ReturnType<typeof setTimeout> | null = null;
  private liveReadyRelays = new Set<string>();
  private reconnectRecoveryTasks = new Map<string, { revision: number }>();
  private inFlightReconnectTasks = new Set<Promise<void>>();
  private historyStartRequested = false;
  private skipRecentForwardOnReady = false;
  private listeners = new Set<DmServiceListener>();
  /** Owned by long-lived UI (the app shell); NOT cleared on destroy. */
  private syncRequestListeners = new Set<(event: Event) => void>();
  private keyTransferListeners = new Set<(event: Event) => void>();
  /** Requester client keys with a recently observed 4455. This short-lived
   * cache handles relay delivery reordering: a fulfilled 4454 must not open an
   * approval prompt when it arrives after its response. */
  private fulfilledSyncRequestClients = new Set<string>();
  private encryptionKeyChangedListeners = new Set<(newPubkey: string) => void>();
  /** Tracks which conversation the user is currently looking at, so incoming
   * messages for it don't bump unreadCount. */
  private independentReceiver = false;
  private expiryWatch: {
    accountPubkey: string;
    running: boolean;
    requested: boolean;
    timer: ReturnType<typeof setTimeout> | undefined;
  } | null = null;
  private receivePresence: boolean | undefined;
  private receiveCurrentPresence?: () => ConversationPresence;
  private activeConversation: { accountPubkey: string; conversationKey: string } | null = null;
  /** Incoming gift wraps are processed through this queue rather than all at
   * once. On (re)connect a relay replays the whole history matching the
   * subscription; decrypting every one (NIP-44, synchronous CPU) back-to-back
   * would freeze the JS thread — taps queue up and then all fire at once. The
   * queue decrypts in small batches and yields between them so the UI stays
   * responsive during the replay burst. */
  private giftWrapQueue: {
    event: Event;
    intake: RumorIntake;
    syncCursor: ReturnType<typeof peekSyncCursor>;
  }[] = [];
  private drainingGiftWraps = false;
  /** Retry failures after key reload; bound repeated work within one receive session. */
  private failedGiftWraps = new Map<string, Extract<GiftWrapUnwrapOutcome, { status: 'failed' }>>();
  /** Gift-wrap jobs that have crossed an async boundary. Account removal waits
   * for this set after invalidating the session so no stale write can race the
   * deletion of that account's rows. */
  private inFlightGiftWrapTasks = new Set<Promise<Rumor[] | null>>();
  /** Which relays delivered each incoming gift wrap this session, keyed by the
   * **gift wrap** id (what `receivedEvent` reports — the wrap isn't decrypted
   * yet). Populated for every relay delivery (not just the first), so the source
   * relays can be a true union. `rumorId` is filled once the wrap is decrypted +
   * stored, bridging to the message row id the UI looks up by. Bounded by
   * {@link GIFT_WRAP_SEEN_LIMIT} + age prune; replaces nostr-tools' unbounded,
   * pool-wide `seenOn`. */
  private giftWrapSeenOn = new Map<string, { relays: Set<string>; at: number; rumorId?: string }>();
  /** rumor id → gift wrap id, so the message-info drawer can look up the live
   * source-relay union by the row id it has. Pruned alongside `giftWrapSeenOn`. */
  private rumorToGiftWrap = new Map<string, string>();
  /** Signs NIP-42 auth for relay reads (subscribe/backfill query). */
  private signAuth: ((authEvt: EventTemplate) => Promise<Event>) | null = null;
  /** Signs a seal (kind 13) with the identity key, so the recipient can verify
   * the rumor's claimed author. Same identity signer as `signAuth`. */
  private signSeal: SignSeal | null = null;
  /** Bumped on every init/destroy so an in-flight backfill loop from a previous
   * account/session detects it's stale and stops. */
  private syncEpoch = 0;
  private receiveAbort: AbortController | null = null;
  private initializingAccountPubkey: string | null = null;
  private deferredRelayReinit = false;
  private historyBackfillTasks = new Map<string, Promise<void>>();
  private inFlightHistoryTasks = new Set<Promise<void>>();
  private historyCompletedRelays = new Set<string>();
  private historyRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private historyRetryAttempts = new Map<string, number>();
  private removeHistoryAppStateListener: (() => void) | null = null;
  private removeUserReturnedListener: (() => void) | null = null;
  private notificationPolls = new Set<AbortController>();
  private latestKeyAnnouncement: Event | null = null;

  async init(opts: {
    accountPubkey: string;
    dmRelays: string[];
    metadata?: MessagingMetadata;
    localWriteRelays?: string[];
    /** A just-created local identity has no history before its first live session. */
    skipInitialHistory?: boolean;
    abort?: AbortSignal;
  }): Promise<void> {
    const profile = createPerfSpan('dm.init', { relays: opts.dmRelays.length });
    this.destroy();

    const epoch = this.syncEpoch;
    const controller = new AbortController();
    this.receiveAbort = controller;
    this.initializingAccountPubkey = opts.accountPubkey;
    const cancel = () => {
      if (this.syncEpoch === epoch) this.destroy();
    };
    opts.abort?.addEventListener('abort', cancel, { once: true });
    let keySyncRequired: string | null = null;
    const checkCurrent = () => {
      if (keySyncRequired) throw new MessagingKeySyncRequiredError(keySyncRequired);
      if (opts.abort?.aborted || controller.signal.aborted || this.syncEpoch !== epoch) {
        throw new Error('Messaging initialization was cancelled.');
      }
    };
    let signerPromise: Promise<Signer> | null = null;
    const signWithIdentity: SignSeal = (template) => {
      signerPromise ??= buildSigner(opts.accountPubkey);
      return signerPromise.then((signer) => signer.signEvent(template));
    };
    try {
      checkCurrent();
      const metadata =
        opts.metadata ??
        (await resolveMessagingMetadata(opts.accountPubkey, {
          signAuth: signWithIdentity,
          abort: controller.signal,
        }));
      checkCurrent();
      if (metadata.accountPubkey !== opts.accountPubkey)
        throw new Error('Messaging account mismatch.');
      const currentKey = await loadEncryptionKeypair(opts.accountPubkey);
      checkCurrent();
      const remote = metadata.announcement && getEncryptionPubkeyFromEvent(metadata.announcement);
      const haveRemote =
        !remote ||
        remote === currentKey?.pubkey ||
        (currentKey !== null && (await hasEncryptionKey(opts.accountPubkey, remote)));
      checkCurrent();
      if (remote && !haveRemote) {
        this.pauseForKeySync(opts.accountPubkey, remote);
        throw new MessagingKeySyncRequiredError(remote);
      }
      if (!currentKey) throw new Error('No messaging encryption key is available.');
      this.accountPubkey = opts.accountPubkey;
      this.encryptionKeypair = currentKey;
      this.latestKeyAnnouncement = metadata.announcement;
      this.dmRelays = metadata.dmRelays;
      // Seed the block-list mirror before the incoming subscription opens, so a
      // blocked sender's gift wraps are dropped from the very first delivery.
      await profileAsync(profile, 'db.loadBlockedIntoCache', () =>
        loadBlockedIntoCache(opts.accountPubkey),
      );
      // Key transfers use the account's DM and write relays.
      checkCurrent();
      const keyTransferRelays = await profileAsync(profile, 'db.loadKeyRelays', () =>
        opts.localWriteRelays
          ? Promise.resolve([...new Set([...this.dmRelays, ...opts.localWriteRelays])])
          : ownKeyTransferRelays(opts.accountPubkey),
      );

      checkCurrent();
      this.keyTransferRelays = keyTransferRelays;
      await profileAsync(profile, 'watcher.init', () =>
        encryptionKeyWatcher.init({ dmRelays: this.dmRelays }),
      );

      checkCurrent();
      this.signAuth = signWithIdentity;
      this.signSeal = signWithIdentity;
      const signAuth = signWithIdentity;

      // The self-event stream owns every long-lived REQ watching our own
      // non-message events (4454/4455 key sync, 10044 rotation, the 30000 private
      // sets, 10030/10063 public lists, own 10002/10050 relay lists) and routes
      // them back into this service's handlers or the domain reconcilers. This
      // service keeps only the gift-wrap tail + history backfill.
      selfEventStream.configure({
        accountPubkey: opts.accountPubkey,
        signAuth,
        getSigner: () => {
          signerPromise ??= buildSigner(opts.accountPubkey);
          return signerPromise;
        },
        handlers: {
          onKeyRequest: (event) => this.handleClientKeyAnnouncement(event),
          onKeyTransfer: (event) => this.handleKeyTransfer(event),
          onKeyAnnouncement: (event) => {
            keySyncRequired = this.handleEncryptionKeyAnnouncement(event);
          },
          onOwnRelayListsChanged: () => this.refreshRelayConfiguration(opts.accountPubkey),
        },
      });
      await profileAsync(profile, 'relay.startSelfEventStream', () =>
        selfEventStream.start(opts.localWriteRelays),
      );
      checkCurrent();

      configureSyncRelays(opts.accountPubkey, this.dmRelays);

      // Receive only future arrivals, including backdated wraps. Paged history
      // starts after effective EOSE so its cutoff cannot precede live readiness.
      this.dmLiveSubUnsub = profileSync(profile, 'relay.subscribeDmLive', () =>
        relayPool.subscribe({
          label: 'dm.live',
          relays: this.dmRelays,
          filters: [{ kinds: [KIND_GIFT_WRAP], '#p': [opts.accountPubkey], limit: 0 }],
          onRelayEose: (relayUrl) => {
            if (this.syncEpoch !== epoch) return;
            if (this.liveReadyRelays.has(relayUrl)) {
              this.startRelayReconnectRecovery(relayUrl);
              return;
            }
            this.liveReadyRelays.add(relayUrl);
            if (this.historyStartRequested) {
              this.startRelayHistoryBackfill(relayUrl, this.skipRecentForwardOnReady);
            }
          },
          onEvent: (event, relayUrl) => {
            if (this.syncEpoch !== epoch) return;
            this.recordGiftWrapSeen(event.id, relayUrl);
            this.enqueueGiftWrap(event, 'live', peekSyncCursor(opts.accountPubkey));
          },
          // The first gift-wrap delivery is recorded in onEvent. Later
          // cross-relay duplicates are deduped before onEvent, so use the
          // already-created entry to grow their exact source-relay union.
          onReceived: (relayUrl, id) => {
            if (this.giftWrapSeenOn.has(id)) this.recordGiftWrapSeen(id, relayUrl);
          },
          // Socket/subscription health, not EOSE, drives the connection label. The
          // managed pool moves back to `connecting` when every physical relay
          // subscription is down and restores it after any relay recovers.
          onStatusChange: (status) => {
            if (this.syncEpoch === epoch) {
              syncStatusStore.getState().setConnected(status !== 'connecting');
            }
          },
          signAuth,
        }),
      );

      checkCurrent();
      // Only foreground entry may start a history pass. Background routing/key
      // reinitialization still restores live intake without starting history.
      let previousState = platform.appState.currentState();
      this.removeHistoryAppStateListener = platform.appState.addChangeListener((state) => {
        const enteredForeground = state === 'active' && previousState !== 'active';
        previousState = state;
        if (enteredForeground && this.syncEpoch === epoch) {
          this.startHistoryBackfill(!IS_IOS);
          relayMessageOutbox.wake(opts.accountPubkey);
        }
      });
      this.removeUserReturnedListener = platform.notifications.addUserReturnedListener(() => {
        if (this.syncEpoch !== epoch) return;
        const active = this.activeConversation;
        if (active?.accountPubkey === opts.accountPubkey) {
          void this.markConversationAsRead(active.accountPubkey, active.conversationKey).catch(
            (error) => console.warn('[dm] Failed to mark the active conversation as read.', error),
          );
        }
      });
      if (!opts.skipInitialHistory) this.startHistoryBackfill();
      relayMessageOutbox.activate({
        accountPubkey: opts.accountPubkey,
        encryptionKeypair: currentKey,
        dmRelays: this.dmRelays,
        signSeal: signWithIdentity,
      });
      receiveSessionStore.setState({ status: 'ready', accountPubkey: opts.accountPubkey }, true);
    } catch (error) {
      if (this.syncEpoch === epoch) this.destroy();
      throw error;
    } finally {
      opts.abort?.removeEventListener('abort', cancel);
      if (this.syncEpoch === epoch) {
        this.initializingAccountPubkey = null;
        if (this.deferredRelayReinit) {
          this.deferredRelayReinit = false;
          this.scheduleRelayListReinit();
        }
      }
      profile?.end();
    }
  }

  destroy(): void {
    relayMessageOutbox.deactivate();
    if (receiveSessionStore.getState().status !== 'key-required') {
      receiveSessionStore.setState({ status: 'stopped', accountPubkey: null }, true);
    }
    for (const controller of this.notificationPolls) controller.abort();
    this.notificationPolls.clear();
    this.receiveAbort?.abort();
    this.receiveAbort = null;
    this.initializingAccountPubkey = null;
    this.deferredRelayReinit = false;
    this.removeHistoryAppStateListener?.();
    this.removeHistoryAppStateListener = null;
    this.removeUserReturnedListener?.();
    this.removeUserReturnedListener = null;
    this.historyBackfillTasks.clear();
    this.historyCompletedRelays.clear();
    for (const timer of this.historyRetryTimers.values()) clearTimeout(timer);
    this.historyRetryTimers.clear();
    this.historyRetryAttempts.clear();
    this.liveReadyRelays.clear();
    this.reconnectRecoveryTasks.clear();
    this.historyStartRequested = false;
    this.skipRecentForwardOnReady = false;
    this.latestKeyAnnouncement = null;
    this.dmLiveSubUnsub?.();
    this.dmLiveSubUnsub = null;
    selfEventStream.destroy();
    if (this.relayListReinitTimer) {
      clearTimeout(this.relayListReinitTimer);
      this.relayListReinitTimer = null;
    }
    this.giftWrapQueue = [];
    this.giftWrapSeenOn.clear();
    this.failedGiftWraps.clear();
    this.rumorToGiftWrap.clear();
    this.signAuth = null;
    this.signSeal = null;
    this.fulfilledSyncRequestClients.clear();
    // Invalidate any in-flight backfill loop (it checks the epoch each round).
    this.syncEpoch++;
    // Back to "connecting" for the next account/session (no live subs now).
    syncStatusStore.getState().reset();
    encryptionKeyWatcher.destroy();
    this.accountPubkey = null;
    this.encryptionKeypair = null;
    this.dmRelays = [];
    this.keyTransferRelays = [];
  }

  /** Invalidate the session immediately, then wait only for already-started
   * gift-wrap writes to settle. Used before destructive account-data removal;
   * ordinary account switches remain synchronous and rely on epoch guards. */
  async destroyAndWaitForWrites(): Promise<void> {
    this.destroy();
    await Promise.all([
      relayMessageOutbox.waitForIdle(),
      Promise.allSettled(Array.from(this.inFlightHistoryTasks)),
      Promise.allSettled(Array.from(this.inFlightReconnectTasks)),
      (async () => {
        while (this.inFlightGiftWrapTasks.size > 0) {
          await Promise.allSettled(Array.from(this.inFlightGiftWrapTasks));
        }
      })(),
    ]);
  }

  /** Register a listener for incoming Key Transfer requests (kind 4454 from
   * another of the user's devices). Owned by the app shell. */
  onSyncRequest(fn: (event: Event) => void): () => void {
    this.syncRequestListeners.add(fn);
    return () => this.syncRequestListeners.delete(fn);
  }

  /** Register a listener for a 4455 emitted by one of this account's devices.
   * The recipient device alone can decrypt it; other devices use its routed
   * client key only to withdraw their redundant approval prompt. */
  onKeyTransfer(fn: (event: Event) => void): () => void {
    this.keyTransferListeners.add(fn);
    return () => this.keyTransferListeners.delete(fn);
  }

  /**
   * Watches the requester's advertised return relays while an approval is
   * visible. A responding device publishes there as well as to its own DM and
   * write relays, so this lets another approving device withdraw its prompt
   * even when its local relay lists differ from the responder's.
   */
  watchSyncRequestResolution(request: Event): () => void {
    const accountPubkey = this.accountPubkey;
    const clientPubkey = getClientPubkeyFromEvent(request);
    if (!accountPubkey || !clientPubkey) return () => {};

    const relays = Array.from(
      new Set([...this.keyTransferRelays, ...getKeySyncRelayHints(request)]),
    );
    if (relays.length === 0) return () => {};

    return relayPool.subscribe({
      label: 'key-transfer-resolution',
      relays,
      filter: {
        kinds: [KIND_KEY_TRANSFER],
        authors: [accountPubkey],
        '#p': [clientPubkey],
      },
      onEvent: (event) => this.handleKeyTransfer(event),
      signAuth: this.signAuth ?? undefined,
    });
  }

  /** Register a listener for encryption-key rotation observed on another device. */
  onEncryptionKeyChanged(fn: (newPubkey: string) => void): () => void {
    this.encryptionKeyChangedListeners.add(fn);
    return () => this.encryptionKeyChangedListeners.delete(fn);
  }

  /** Remember a handled 4454 id so its approval prompt doesn't re-fire. */
  async markSyncRequestProcessed(eventId: string): Promise<void> {
    if (!this.accountPubkey) return;
    await persistSyncRequestProcessed(this.accountPubkey, eventId);
  }

  addListener(listener: DmServiceListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The account this service is currently bound to (null before init / after
   * destroy). Lets the notification listener attribute a live rumor without
   * re-reading the active-account store. */
  getAccountPubkey(): string | null {
    return this.accountPubkey;
  }

  getLatestKeyAnnouncement(): Event | null {
    return this.latestKeyAnnouncement;
  }

  setActiveConversation(accountPubkey: string, conversationKey: string): void {
    this.activeConversation = { accountPubkey, conversationKey };
    void platform.pushNotifications
      ?.setActiveConversation?.(this.activeConversation)
      .catch(() => {});
  }

  /** Queue TTL-gated key and DM-relay refreshes without blocking conversation entry. */
  refreshCounterpartyMessagingMetadata(accountPubkey: string, pubkeys: string[]): void {
    void resolvePeersMessagingMetadata(
      pubkeys.filter((pubkey) => pubkey !== accountPubkey),
      this.dmRelays,
    );
  }

  /**
   * Whether we can deliver a NIP-17 DM to `pubkey` right now. Both pieces are
   * required: an authenticated encryption key (from kind 10044 or a verified
   * incoming seal, to encrypt to) AND at least one DM inbox relay (kind 10050,
   * to deliver to — the recipient doesn't read ours).
   * Missing either makes the contact literally unreachable, so the chat screen
   * gates the composer on this instead of letting a send fail silently. Lookups
   * are cache-first; an established conversation answers from the materialized
   * key row and prefetched relay data.
   */
  async checkDmSupport(
    accountPubkey: string,
    pubkey: string,
    opts?: { force?: boolean; onRelayQuery?: () => void },
  ): Promise<{ encryptionKey: boolean; relays: boolean }> {
    // Note-to-self: we obviously support ourselves (our own key + relays are
    // local), so resolve instantly without a relay round-trip.
    if (pubkey === accountPubkey) {
      return { encryptionKey: true, relays: true };
    }
    const metadata = await resolvePeerMessagingMetadata({
      peerPubkey: pubkey,
      searchRelays: this.dmRelays,
      force: opts?.force,
      onRelayQuery: opts?.onRelayQuery,
    });
    const encKey = metadata.encryptionPubkey;
    const relays = metadata.dmRelays;
    // Persist readiness only while both independently required pieces exist.
    if (encKey && relays.length > 0) {
      const set = {
        encryptionPubkey: encKey,
        dmRelays: relays,
        checkedAt: Math.floor(Date.now() / 1000),
      };
      await db
        .insert(peerDmInfo)
        .values({ pubkey, ...set })
        .onConflictDoUpdate({ target: peerDmInfo.pubkey, set })
        .catch(() => {});
    } else {
      await db
        .delete(peerDmInfo)
        .where(eq(peerDmInfo.pubkey, pubkey))
        .catch(() => {});
    }
    return { encryptionKey: !!encKey, relays: relays.length > 0 };
  }

  /**
   * Local DM-support verdict from the persisted {@link peerDmInfo} row.
   * A row exists only while both a peer key and DM relays are available, so its
   * presence is a `ready` verdict. `null` makes the composer recheck both local
   * materialized sources before it considers querying relays. `at` drives the TTL.
   * Self is always reachable.
   */
  async getCachedDmSupport(
    accountPubkey: string,
    pubkey: string,
  ): Promise<{ encryptionKey: boolean; relays: boolean; at: number } | null> {
    if (pubkey === accountPubkey) {
      return { encryptionKey: true, relays: true, at: Date.now() };
    }
    const row = await db
      .select({ checkedAt: peerDmInfo.checkedAt })
      .from(peerDmInfo)
      .where(eq(peerDmInfo.pubkey, pubkey))
      .get();
    if (!row) return null;
    return { encryptionKey: true, relays: true, at: row.checkedAt * 1000 };
  }

  clearActiveConversation(): void {
    this.activeConversation = null;
    void platform.pushNotifications?.setActiveConversation?.(null).catch(() => {});
  }

  /** Zero out unreadCount and advance the read cursor to the newest message. */
  async markConversationAsRead(accountPubkey: string, conversationKey: string): Promise<void> {
    await db
      .update(conversations)
      .set(markReadFields())
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.conversationKey, conversationKey),
        ),
      );
  }

  /**
   * Capture the unread boundary for the "unread messages" divider, then mark the
   * conversation read — in one call, because opening a chat marks it read (which
   * advances `lastReadOrderAt` and would wipe the boundary). Returns:
   *
   * - `lastReadOrderAt` / `lastReadMessageId` — the persisted `(order_at, id)`
   *   cursor where the divider sits. Message persistence advances it for our
   *   own sends and reactions (including synced ones) and for messages
   *   received while the conversation is active. Null means there is no prior
   *   read history to divide from.
   * - `unreadCount` — the unread tally past that cursor (kind 14/15), capped at
   *   {@link UNREAD_CAP}. The **same primitive** (`countUnreadCapped`) maintains
   *   the stored `conversations.unreadCount` that the list badge reads, so the
   *   in-chat number and the outside badge are always one figure. Recomputing
   *   here ensures the divider and stored badge use the same cursor.
   * - `firstUnreadOrderAt` / `firstUnreadMessageId` — the exact first row past
   *   the cursor. This indexed one-row lookup lets the UI preload toward, or
   *   directly anchor on, the divider without counting or loading all history.
   *
   * The read runs right after `setActiveConversation`, so a message landing in
   * the gap is `isActive` and never bumps anything.
   */
  async captureUnreadAndMarkRead(
    accountPubkey: string,
    conversationKey: string,
  ): Promise<{
    unreadCount: number;
    lastReadOrderAt: number | null;
    lastReadMessageId: string | null;
    firstUnreadOrderAt: number | null;
    firstUnreadMessageId: string | null;
  }> {
    const convRows = await db
      .select({
        lastReadOrderAt: conversations.lastReadOrderAt,
        lastReadMessageId: conversations.lastReadMessageId,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.conversationKey, conversationKey),
        ),
      )
      .limit(1);
    const watermark =
      convRows[0]?.lastReadOrderAt != null
        ? { orderAt: convRows[0].lastReadOrderAt, id: convRows[0].lastReadMessageId ?? '' }
        : null;

    const [unreadCount, firstUnreadRows] = await Promise.all([
      countUnreadCapped(db, accountPubkey, conversationKey, watermark),
      watermark
        ? db
            .select({ orderAt: messages.orderAt, id: messages.id })
            .from(messages)
            .where(unreadWhere(accountPubkey, conversationKey, watermark))
            .orderBy(asc(messages.orderAt), desc(messages.id))
            .limit(1)
        : Promise.resolve([]),
    ]);

    await this.markConversationAsRead(accountPubkey, conversationKey);
    return {
      unreadCount,
      lastReadOrderAt: watermark?.orderAt ?? null,
      lastReadMessageId: watermark?.id || null,
      firstUnreadOrderAt: firstUnreadRows[0]?.orderAt ?? null,
      firstUnreadMessageId: firstUnreadRows[0]?.id ?? null,
    };
  }

  /** Manually flag a (read) conversation as unread — a self-reminder. Sets a
   * count of 1 so it shows the unread badge and counts toward the tab total;
   * opening the conversation clears it via {@link markConversationAsRead}. */
  async markConversationAsUnread(accountPubkey: string, conversationKey: string): Promise<void> {
    await db
      .update(conversations)
      .set({ unreadCount: 1 })
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.conversationKey, conversationKey),
        ),
      );
  }

  async deleteMessage(
    accountPubkey: string,
    messageId: string,
    forEveryone: boolean,
  ): Promise<void> {
    await this.deleteMessages(accountPubkey, [messageId], forEveryone);
  }

  async deleteMessages(
    accountPubkey: string,
    messageIds: readonly string[],
    forEveryone: boolean,
  ): Promise<void> {
    await this.deleteRelayTargets(accountPubkey, messageIds, forEveryone);
  }

  async retractReaction(
    accountPubkey: string,
    conversationKey: string,
    reactionId: string,
  ): Promise<void> {
    await this.deleteRelayTargets(accountPubkey, [reactionId], true, conversationKey);
  }

  private async deleteRelayTargets(
    accountPubkey: string,
    messageIds: readonly string[],
    forEveryone: boolean,
    reactionConversationKey?: string,
  ): Promise<void> {
    const deleted = await db.transaction(async (tx) => {
      if (this.independentReceiver && !(await canReceiveForAccount(accountPubkey, tx))) return [];
      const ids = [...new Set(messageIds)];
      let share = forEveryone;
      for (let start = 0; share && start < ids.length; start += 250) {
        const peerMessage = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(
              eq(messages.accountPubkey, accountPubkey),
              inArray(messages.id, ids.slice(start, start + 250)),
              ne(messages.senderPubkey, accountPubkey),
            ),
          )
          .limit(1)
          .get();
        share = !peerMessage;
      }
      const changes: { id: string; conversationKey: string }[] = [];
      for (const id of ids) {
        const target = await this.findDeletionTarget(tx, accountPubkey, id);
        if (!target || target.deleted || target.conversation.deliveryKind !== 'relay') continue;
        if (reactionConversationKey !== undefined) {
          if (
            target.kind !== KIND_REACTION ||
            target.senderPubkey !== accountPubkey ||
            target.conversationKey !== reactionConversationKey
          )
            continue;
        } else if (!isDeletableMessage(target.kind, target.tags, !!target.conversation.groupId))
          continue;

        const timestamp = rumorTimestampFromOrderAt(
          Math.max(nextRumorTimestamp().orderAt, target.orderAt + 1),
        );
        const tags = withMessageOrderTag(
          [
            ['e', target.id],
            ['k', String(target.kind)],
            ...(share ? getPTags(target.tags) : [accountPubkey]).map((pubkey) => ['p', pubkey]),
          ],
          timestamp.millisecond,
        );
        const rumor = buildRumor(
          {
            kind: KIND_MESSAGE_DELETION,
            content: '',
            tags,
            created_at: timestamp.createdAt,
          },
          accountPubkey,
        );
        const result = await this.storeMessageDeletion(
          tx,
          accountPubkey,
          target,
          withUserDeletionSource(rumor, accountPubkey),
          true,
        );
        if (typeof result === 'string') changes.push({ id, conversationKey: result });
      }
      return changes;
    });
    if (deleted.length === 0) return;
    for (const { id, conversationKey } of deleted)
      emitMessageDeletion(accountPubkey, conversationKey, id);
    relayMessageOutbox.wake(accountPubkey);
  }

  /** Set the receiver's deadline once, on a foreground viewport observation. */
  async markDisappearingMessagesSeen(
    accountPubkey: string,
    conversationKey: string,
    ids: string[],
    seenAt = Date.now(),
  ): Promise<void> {
    if (
      !ids.length ||
      platform.appState.currentState() !== 'active' ||
      platform.notifications.shouldNotifyNow()
    )
      return;
    const updated = await db.transaction(async (tx) => {
      if (!(await canReceiveForAccount(accountPubkey, tx))) return [];
      return tx
        .update(messages)
        .set({
          expiresAt: sql`${seenAt} + ${messages.disappearAfterSeconds} * 1000`,
        })
        .where(
          and(
            eq(messages.accountPubkey, accountPubkey),
            eq(messages.conversationKey, conversationKey),
            inArray(messages.id, ids),
            ne(messages.senderPubkey, accountPubkey),
            eq(messages.deleted, false),
            isNotNull(messages.disappearAfterSeconds),
            isNull(messages.expiresAt),
          ),
        )
        .returning({ id: messages.id, expiresAt: messages.expiresAt });
    });
    if (updated.length) {
      emitMessageDeadlines(accountPubkey, conversationKey, updated);
      this.requestExpirySweep(accountPubkey);
    }
  }

  /** Clears expired content locally without publishing a deletion. */
  async expireDisappearingMessages(accountPubkey: string): Promise<number | null> {
    const now = Date.now();
    while (true) {
      const batch = await db.transaction(async (tx) => {
        if (!(await canReceiveForAccount(accountPubkey, tx))) return [];
        const due = await tx
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(
              eq(messages.accountPubkey, accountPubkey),
              lte(messages.expiresAt, now),
              eq(messages.deleted, false),
            ),
          )
          .orderBy(asc(messages.expiresAt))
          .limit(32);
        const deleted: { id: string; conversationKey: string }[] = [];
        for (const { id } of due) {
          const target = await this.findDeletionTarget(tx, accountPubkey, id);
          if (!target) throw new Error('Expiring message has no conversation');
          await this.hideDeletedMessage(tx, accountPubkey, target);
          deleted.push({ id, conversationKey: target.conversationKey });
        }
        return deleted;
      });
      if (!batch.length) break;
      for (const { id, conversationKey } of batch)
        emitMessageDeletion(accountPubkey, conversationKey, id);
    }

    const next = await db
      .select({ expiresAt: messages.expiresAt })
      .from(messages)
      .where(
        and(
          eq(messages.accountPubkey, accountPubkey),
          isNotNull(messages.expiresAt),
          eq(messages.deleted, false),
        ),
      )
      .orderBy(asc(messages.expiresAt))
      .limit(1)
      .get();
    return next?.expiresAt ?? null;
  }

  watchDisappearingMessages(accountPubkey: string): () => void {
    const sweep = {
      accountPubkey,
      running: false,
      requested: false,
      timer: undefined as ReturnType<typeof setTimeout> | undefined,
    };
    this.expiryWatch = sweep;
    const refresh = () => this.requestExpirySweep(accountPubkey);
    const offAppState = platform.appState.addChangeListener((state) => {
      if (state === 'active') refresh();
    });
    const offUserReturned = platform.notifications.addUserReturnedListener(refresh);
    const offStored = subscribeToStoredMessageExpiry((storedAccount) => {
      if (storedAccount === accountPubkey) refresh();
    });
    refresh();
    return () => {
      if (this.expiryWatch === sweep) this.expiryWatch = null;
      clearTimeout(sweep.timer);
      offAppState();
      offUserReturned();
      offStored();
    };
  }

  private requestExpirySweep(accountPubkey: string): void {
    const watch = this.expiryWatch;
    if (watch?.accountPubkey !== accountPubkey) return;
    clearTimeout(watch.timer);
    if (watch.running) {
      watch.requested = true;
      return;
    }
    watch.running = true;
    void this.expireDisappearingMessages(accountPubkey)
      .then((next) => {
        if (this.expiryWatch === watch) {
          const delay = next === null ? 60_000 : Math.min(60_000, Math.max(0, next - Date.now()));
          watch.timer = setTimeout(() => this.requestExpirySweep(accountPubkey), delay);
        }
      })
      .catch((error) => {
        console.warn('[dm] Could not expire disappearing messages.', error);
        if (this.expiryWatch === watch)
          watch.timer = setTimeout(() => this.requestExpirySweep(accountPubkey), 5000);
      })
      .finally(() => {
        watch.running = false;
        if (this.expiryWatch === watch && watch.requested) {
          watch.requested = false;
          this.requestExpirySweep(accountPubkey);
        }
      });
  }

  private findDeletionTarget(
    tx: Pick<typeof db, 'select'>,
    accountPubkey: string,
    messageId: string,
  ) {
    return tx
      .select({ ...deletionTargetFields, conversation: conversations })
      .from(messages)
      .innerJoin(
        conversations,
        and(
          eq(conversations.accountPubkey, messages.accountPubkey),
          eq(conversations.conversationKey, messages.conversationKey),
        ),
      )
      .where(and(eq(messages.accountPubkey, accountPubkey), eq(messages.id, messageId)))
      .get();
  }

  private async applyMessageDeletion(
    accountPubkey: string,
    rumor: Rumor,
    keepPending = false,
    isCurrent?: () => boolean,
  ): Promise<boolean | null> {
    const targets = rumor.tags.filter((tag) => tag[0] === 'e');
    if (targets.length !== 1 || !/^[a-f0-9]{64}$/.test(targets[0][1] ?? '')) return null;
    const targetId = targets[0][1];
    const affectedConversation = await db.transaction(async (tx) => {
      if (isCurrent?.() === false) return null;
      if (this.independentReceiver && !(await canReceiveForAccount(accountPubkey, tx))) return null;
      const target = await this.findDeletionTarget(tx, accountPubkey, targetId);
      if (isCurrent?.() === false) return null;
      if (target) return this.storeMessageDeletion(tx, accountPubkey, target, rumor, false);
      if (!keepPending) return null;
      const inserted = await tx
        .insert(messageDeletions)
        .values({
          accountPubkey,
          id: rumor.id,
          orderAt: messageOrderAt(rumor),
          rumor,
          pendingTargetId: targetId,
        })
        .onConflictDoNothing()
        .returning({ id: messageDeletions.id });
      return isSelfAddressedMessageDeletion(rumor, accountPubkey) ? inserted.length > 0 : null;
    });

    if (typeof affectedConversation === 'string') {
      emitMessageDeletion(accountPubkey, affectedConversation, targetId);
      return true;
    }
    return affectedConversation;
  }

  private async recordMessageDeletion(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    accountPubkey: string,
    rumor: Rumor,
    enqueue: boolean,
  ): Promise<boolean> {
    const inserted = await tx
      .insert(messageDeletions)
      .values({
        accountPubkey,
        id: rumor.id,
        orderAt: messageOrderAt(rumor),
        rumor,
      })
      .onConflictDoNothing()
      .returning({ id: messageDeletions.id });
    if (!inserted.length) return false;
    if (enqueue) {
      const createdAt = Math.floor(Date.now() / 1000);
      if (reactionRetractionTarget(rumor)) {
        // Each original recipient completes independently; one missing key or
        // relay list must neither drop that recipient nor delay the others.
        const participants = new Set([accountPubkey, ...getPTags(rumor.tags)]);
        await tx.insert(relayOutboxJobs).values(
          Array.from(participants, (recipientPubkey) => ({
            accountPubkey,
            messageId: rumor.id,
            scope: 'selected_copy' as const,
            recipientPubkey,
            createdAt,
          })),
        );
      } else {
        await tx.insert(relayOutboxJobs).values({
          accountPubkey,
          messageId: rumor.id,
          scope: 'all_recipient_relays',
          createdAt,
        });
      }
    }
    return true;
  }

  private async storeMessageDeletion(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    accountPubkey: string,
    target: NonNullable<Awaited<ReturnType<DmService['findDeletionTarget']>>>,
    rumor: Rumor,
    enqueue: boolean,
  ): Promise<string | boolean | null> {
    if (
      target.conversation.deliveryKind !== 'relay' ||
      !canApplyMessageDeletion(accountPubkey, target, rumor, !!target.conversation.groupId)
    )
      return null;

    if (!(await this.recordMessageDeletion(tx, accountPubkey, rumor, enqueue))) return false;
    if (
      !target.deleted &&
      target.disappearAfterSeconds != null &&
      !isSelfAddressedMessageDeletion(rumor, accountPubkey)
    ) {
      // Preserve an account-only archive marker for an explicit shared deletion.
      await this.recordMessageDeletion(
        tx,
        accountPubkey,
        privateArchiveDeletionRumor(
          accountPubkey,
          target.id,
          target.kind,
          rumor.pubkey === accountPubkey ? rumor : null,
        ),
        false,
      );
    }
    if (!target.deleted) await this.hideDeletedMessage(tx, accountPubkey, target);
    // Count after hiding the target. Automatic expiry and archive markers skip this path.
    if (isOwnDeletionEvent(rumor, accountPubkey, target.disappearAfterSeconds != null)) {
      await advanceReadForOwnEvent(tx, accountPubkey, target.conversationKey, rumor);
    }
    return target.deleted ? true : target.conversationKey;
  }

  private async hideDeletedMessage(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    accountPubkey: string,
    target: NonNullable<Awaited<ReturnType<DmService['findDeletionTarget']>>>,
  ): Promise<string> {
    const messageScope = and(eq(messages.accountPubkey, accountPubkey), eq(messages.id, target.id));
    if (target.disappearAfterSeconds != null) {
      await tx
        .update(messages)
        .set({
          content: '',
          tags: [],
          rumor: scrubbedRumor({
            id: target.id,
            kind: target.kind,
            pubkey: target.senderPubkey,
            created_at: Math.floor(target.orderAt / 1000),
          }),
          replyToId: null,
          subject: null,
          deliveryStatus: null,
          deliveryError: null,
          sourceRelays: null,
          deleted: true,
        })
        .where(messageScope);
      await tx
        .delete(messageMedia)
        .where(
          and(eq(messageMedia.accountPubkey, accountPubkey), eq(messageMedia.messageId, target.id)),
        );
      await tx
        .delete(messageDeliveryCopies)
        .where(
          and(
            eq(messageDeliveryCopies.accountPubkey, accountPubkey),
            eq(messageDeliveryCopies.messageId, target.id),
          ),
        );
      await tx
        .delete(relayOutboxJobs)
        .where(
          and(
            eq(relayOutboxJobs.accountPubkey, accountPubkey),
            eq(relayOutboxJobs.messageId, target.id),
          ),
        );
      if (target.conversation.deliveryKind === 'proximity') {
        await tx
          .delete(outbox)
          .where(and(eq(outbox.accountPubkey, accountPubkey), eq(outbox.messageId, target.id)));
      }
    } else {
      await tx.update(messages).set({ deleted: true }).where(messageScope);
    }
    await tx
      .delete(notificationEvents)
      .where(
        and(
          eq(notificationEvents.accountPubkey, accountPubkey),
          eq(notificationEvents.messageId, target.id),
        ),
      );

    const conversation = target.conversation;
    await clearReactionPreviewForDeletedTarget(tx, conversation, target.id);
    if (target.kind === KIND_REACTION) {
      await tx
        .delete(relayOutboxJobs)
        .where(
          and(
            eq(relayOutboxJobs.accountPubkey, accountPubkey),
            eq(relayOutboxJobs.messageId, target.id),
          ),
        );
      return target.conversationKey;
    }
    const conversationScope = and(
      eq(conversations.accountPubkey, accountPubkey),
      eq(conversations.conversationKey, target.conversationKey),
    );
    if (conversation.lastMessageId === target.id) {
      const newest = await tx
        .select({ id: messages.id, createdAt: messages.createdAt, orderAt: messages.orderAt })
        .from(messages)
        .where(unreadWhere(accountPubkey, target.conversationKey, null))
        .orderBy(desc(messages.orderAt), asc(messages.id))
        .limit(1)
        .get();
      await tx
        .update(conversations)
        .set({
          lastMessageId: newest?.id ?? null,
          lastMessageAt: newest?.createdAt ?? null,
          lastMessageOrderAt: newest?.orderAt ?? null,
          updatedAt: newest?.createdAt ?? conversation.createdAt,
          updatedOrderAt: newest?.orderAt ?? conversation.createdOrderAt,
        })
        .where(conversationScope);
    }
    const selfPubkey = conversation.proximityAccountPubkey ?? accountPubkey;
    if (conversation.unreadCount > 0 && target.senderPubkey !== selfPubkey) {
      const cursor =
        conversation.lastReadOrderAt === null
          ? null
          : {
              orderAt: conversation.lastReadOrderAt,
              id: conversation.lastReadMessageId ?? '',
            };
      const unreadCount = await countUnreadCapped(
        tx,
        accountPubkey,
        target.conversationKey,
        cursor,
      );
      await tx.update(conversations).set({ unreadCount }).where(conversationScope);
    }
    return target.conversationKey;
  }

  /** Capture known future-dated messages before giving the user time to undo. */
  async captureConversationDeletion(
    accountPubkey: string,
    conversationKey: string,
  ): Promise<ConversationDeletionBoundary> {
    const orderAt = nextRumorTimestamp().orderAt;
    const futureMessages = await db
      .select({ id: messages.id, orderAt: messages.orderAt })
      .from(messages)
      .where(
        and(
          eq(messages.accountPubkey, accountPubkey),
          eq(messages.conversationKey, conversationKey),
          gt(messages.orderAt, orderAt),
        ),
      );
    return { orderAt, futureMessages };
  }

  /** Clears local history while retaining the conversation's receive boundary. */
  async deleteConversation(
    accountPubkey: string,
    conversationKey: string,
    boundary?: ConversationDeletionBoundary,
  ): Promise<number | null | undefined> {
    const conversationScope = and(
      eq(conversations.accountPubkey, accountPubkey),
      eq(conversations.conversationKey, conversationKey),
    );
    const messageScope = and(
      eq(messages.accountPubkey, accountPubkey),
      eq(messages.conversationKey, conversationKey),
    );
    const result = await db.transaction(async (tx) => {
      const conversation = await tx.select().from(conversations).where(conversationScope).get();
      if (!conversation) return null;
      if (conversation.groupId && !conversation.membersBootstrapEventId) return 'local-group';

      const deletedOrderAt = Math.max(
        boundary?.orderAt ?? nextRumorTimestamp().orderAt,
        (conversation.deletedOrderAt ?? -1) + 1,
      );
      const futureMessages =
        boundary?.futureMessages.filter((message) => message.orderAt > deletedOrderAt) ??
        (await tx
          .select({ id: messages.id, orderAt: messages.orderAt })
          .from(messages)
          .where(and(messageScope, gt(messages.orderAt, deletedOrderAt))));
      const futureIds = futureMessages.map(({ id }) => id);
      const clearedScope = and(
        messageScope,
        or(
          lte(messages.orderAt, deletedOrderAt),
          sql`${messages.id} IN (SELECT value FROM json_each(${JSON.stringify(futureIds)}))`,
        ),
      );
      const clearedFutureMessages = Object.fromEntries([
        ...Object.entries(conversation.clearedFutureMessages ?? {}).filter(
          ([, orderAt]) => orderAt > deletedOrderAt,
        ),
        ...futureMessages.map(({ id, orderAt }) => [id, orderAt]),
      ]);
      const deletedAt = Math.floor(deletedOrderAt / 1000);
      const messageIds = tx.select({ id: messages.id }).from(messages).where(clearedScope);
      const attachments = await queueConversationAttachmentCleanup(
        accountPubkey,
        conversationKey,
        tx,
        inArray(messageMedia.messageId, messageIds),
      );

      await tx
        .delete(relayOutboxJobs)
        .where(
          and(
            eq(relayOutboxJobs.accountPubkey, accountPubkey),
            inArray(relayOutboxJobs.messageId, messageIds),
          ),
        );
      await tx
        .delete(messageDeliveryCopies)
        .where(
          and(
            eq(messageDeliveryCopies.accountPubkey, accountPubkey),
            inArray(messageDeliveryCopies.messageId, messageIds),
          ),
        );
      await tx
        .delete(outbox)
        .where(and(eq(outbox.accountPubkey, accountPubkey), inArray(outbox.messageId, messageIds)));
      await tx
        .delete(pendingGroupRumors)
        .where(
          and(
            eq(pendingGroupRumors.accountPubkey, accountPubkey),
            eq(pendingGroupRumors.conversationKey, conversationKey),
            inArray(pendingGroupRumors.pendingReason, ['pre_bootstrap', 'pre_bootstrap_archive']),
            lte(pendingGroupRumors.orderAt, deletedOrderAt),
          ),
        );
      await tx.delete(messages).where(clearedScope);
      const newest = await tx
        .select({ id: messages.id, createdAt: messages.createdAt, orderAt: messages.orderAt })
        .from(messages)
        .where(
          and(
            messageScope,
            eq(messages.deleted, false),
            inArray(messages.kind, [KIND_CHAT, KIND_FILE]),
          ),
        )
        .orderBy(desc(messages.orderAt), asc(messages.id))
        .limit(1)
        .get();
      // An own reaction can arrive during the undo window before its target.
      const keepReadCursor =
        conversation.lastReadOrderAt !== null &&
        conversation.lastReadOrderAt > deletedOrderAt &&
        !futureIds.includes(conversation.lastReadMessageId ?? '');
      const readOrderAt = keepReadCursor ? conversation.lastReadOrderAt! : deletedOrderAt;
      const readId = keepReadCursor ? conversation.lastReadMessageId : null;
      const unreadCount = newest
        ? await countUnreadCapped(tx, accountPubkey, conversationKey, {
            orderAt: readOrderAt,
            id: readId ?? '',
          })
        : 0;
      const survivingMessages = tx
        .select({ id: messages.id })
        .from(messages)
        .where(and(messageScope, eq(messages.deleted, false)));
      const keepReaction =
        newest &&
        conversation.reactionPreviewEventId &&
        (await tx
          .select({ id: messages.id })
          .from(messages)
          .where(
            and(
              messageScope,
              eq(messages.id, conversation.reactionPreviewEventId),
              eq(messages.deleted, false),
              inArray(messages.replyToId, survivingMessages),
            ),
          )
          .get());
      await tx
        .update(conversations)
        .set({
          deleted: !newest,
          deletedAt,
          deletedOrderAt,
          clearedFutureMessages: Object.keys(clearedFutureMessages).length
            ? clearedFutureMessages
            : null,
          hasReplied: newest ? conversation.hasReplied : false,
          unreadCount,
          updatedAt: newest?.createdAt ?? conversation.createdAt,
          updatedOrderAt: newest?.orderAt ?? conversation.createdOrderAt,
          lastMessageAt: newest?.createdAt ?? null,
          lastMessageOrderAt: newest?.orderAt ?? null,
          lastMessageId: newest?.id ?? null,
          lastReadAt: keepReadCursor ? conversation.lastReadAt : deletedAt,
          lastReadOrderAt: readOrderAt,
          lastReadMessageId: readId,
          reactionPreviewEventId: keepReaction ? conversation.reactionPreviewEventId : null,
          reactionPreviewOrderAt: keepReaction ? conversation.reactionPreviewOrderAt : null,
          reactionPreviewPending: !!keepReaction && conversation.reactionPreviewPending,
        })
        .where(conversationScope);
      return { deletedOrderAt, attachments, futureIds };
    });
    if (result === 'local-group') {
      await groupService.abandonLocalGroup(accountPubkey, conversationKey);
      return null;
    }
    if (!result) return;
    emitConversationHistoryDeletion(
      accountPubkey,
      conversationKey,
      result.deletedOrderAt,
      result.futureIds,
    );
    void deleteConversationAttachments(result.attachments).catch(() => {});
    return result.deletedOrderAt;
  }

  private isConversationActive(accountPubkey: string, conversationKey: string): boolean {
    return isActiveConversationVisible(
      this.activeConversation,
      accountPubkey,
      conversationKey,
      this.receivePresence ?? !platform.notifications.shouldNotifyNow(),
    );
  }

  private currentReactionPresence(): ConversationPresence {
    return (
      this.receiveCurrentPresence?.() ?? {
        userPresent: this.receivePresence ?? !platform.notifications.shouldNotifyNow(),
        activeConversation: this.activeConversation,
      }
    );
  }

  /** Queue a kind-7 reaction through the durable relay outbox. */
  async sendReaction(opts: SendReactionOpts): Promise<{ rumorId: string }> {
    const timestamp = nextRumorTimestamp();
    const expiration = await this.directExpirationTags(
      opts.accountPubkey,
      opts.recipientPubkeys,
      timestamp.createdAt,
    );
    const customEmoji = typeof opts.emoji === 'string' ? null : opts.emoji;
    const content = typeof opts.emoji === 'string' ? opts.emoji : `:${opts.emoji.shortcode}:`;
    const tags = withMessageOrderTag(
      [
        ...opts.recipientPubkeys.map((recipient): string[] => ['p', recipient]),
        ['e', opts.targetMessageId],
        ...expiration,
        ...(customEmoji
          ? [buildEmojiTag({ shortcode: customEmoji.shortcode, url: customEmoji.url })]
          : []),
      ],
      timestamp.millisecond,
    );
    const rumor = buildRumor(
      { kind: KIND_REACTION, content, tags, created_at: timestamp.createdAt },
      opts.accountPubkey,
    );

    await this.storeRumor(rumor, opts.accountPubkey, undefined, undefined, {
      enqueueRelay: true,
      intake: 'local',
    });
    relayMessageOutbox.wake(opts.accountPubkey);
    return { rumorId: rumor.id! };
  }

  async sendGroupMessage(
    opts: GroupSendBase & {
      kind?: typeof KIND_CHAT | typeof KIND_FILE;
      content: string;
      contentTags?: string[][];
      replyToId?: string;
    },
  ): Promise<{ rumorId: string }> {
    const group = await this.loadWritableGroup(opts.accountPubkey, opts.conversationKey);
    const timestamp = opts.timestamp ?? nextRumorTimestamp();
    const kind = opts.kind ?? KIND_CHAT;
    const content = kind === KIND_CHAT ? normalizeBareNostrUris(opts.content) : opts.content;
    const routingTags = new Set([
      'p',
      'e',
      'h',
      'subject',
      'action',
      'ms',
      DISAPPEAR_AFTER_TAG,
      MESSAGE_EXPIRATION_TAG,
    ]);
    const groupName = group.name;
    const tags = withMessageOrderTag(
      [
        ...group.memberPubkeys
          .filter((member) => member !== opts.accountPubkey)
          .map((member): string[] => ['p', member]),
        ['h', group.groupId],
        ['subject', groupName ?? ''],
        ...(opts.replyToId ? [['e', opts.replyToId]] : []),
        ...(opts.contentTags ?? []).filter((tag) => !routingTags.has(tag[0])),
      ],
      timestamp.millisecond,
    );
    const rumor = buildRumor(
      { kind, content, tags, created_at: timestamp.createdAt },
      opts.accountPubkey,
    );
    const result = await groupReceiveService.receive({
      accountPubkey: opts.accountPubkey,
      rumor,
      intake: 'local',
      active: true,
      senderBlocked: false,
    });
    if (!result.stored) throw new Error('Could not store group message');
    relayMessageOutbox.wake(opts.accountPubkey);
    return { rumorId: rumor.id! };
  }

  async sendGroupReaction(
    opts: GroupSendBase & {
      targetMessageId: string;
      emoji: string | CustomEmoji;
    },
  ): Promise<{ rumorId: string }> {
    const group = await this.loadWritableGroup(opts.accountPubkey, opts.conversationKey);
    if (!group.membersBootstrapEventId) {
      throw new Error('Send a text or file message before reacting in a new group');
    }
    const timestamp = opts.timestamp ?? nextRumorTimestamp();
    const customEmoji = typeof opts.emoji === 'string' ? null : opts.emoji;
    const content = typeof opts.emoji === 'string' ? opts.emoji : `:${opts.emoji.shortcode}:`;
    const rumor = buildRumor(
      {
        kind: KIND_REACTION,
        content,
        tags: withMessageOrderTag(
          [
            ...group.memberPubkeys
              .filter((member) => member !== opts.accountPubkey)
              .map((member): string[] => ['p', member]),
            ['h', group.groupId],
            ['e', opts.targetMessageId],
            ...(customEmoji
              ? [buildEmojiTag({ shortcode: customEmoji.shortcode, url: customEmoji.url })]
              : []),
          ],
          timestamp.millisecond,
        ),
        created_at: timestamp.createdAt,
      },
      opts.accountPubkey,
    );
    const result = await groupReceiveService.receive({
      accountPubkey: opts.accountPubkey,
      rumor,
      intake: 'local',
      active: true,
      senderBlocked: false,
    });
    if (!result.stored) throw new Error('Could not store group reaction');
    relayMessageOutbox.wake(opts.accountPubkey);
    return { rumorId: rumor.id! };
  }

  async sendGroupAction(
    opts: GroupSendBase &
      (
        | { action: 'invite'; memberPubkey: string }
        | { action: 'remove'; memberPubkey: string }
        | { action: 'rename'; name: string | null }
      ),
  ): Promise<{ rumorId: string }> {
    const group = await this.loadWritableGroup(opts.accountPubkey, opts.conversationKey);
    const groupName = group.name;
    if (!group.membersBootstrapEventId) {
      throw new Error('Local-only group changes must update the group draft');
    }
    const timestamp = opts.timestamp ?? nextRumorTimestamp();
    let recipients = group.memberPubkeys.filter((member) => member !== opts.accountPubkey);
    let actionTag: string[];
    let subjectTags: string[][] = [];
    if (opts.action === 'rename') {
      const name = opts.name?.trim() ?? '';
      if ([...name].length > 80) throw new Error('Group name is too long');
      actionTag = ['action', 'rename'];
      subjectTags = [['subject', name]];
    } else {
      if (!isValidMemberPubkey(opts.memberPubkey)) throw new Error('Invalid group member');
      if (opts.action === 'invite') {
        if (group.memberPubkeys.includes(opts.memberPubkey)) {
          throw new Error('Member already belongs to the group');
        }
        recipients = [...new Set([...recipients, opts.memberPubkey])].sort();
      } else if (!group.memberPubkeys.includes(opts.memberPubkey)) {
        throw new Error('Member does not belong to the group');
      }
      actionTag = ['action', opts.action, opts.memberPubkey];
    }
    const rumor = buildRumor(
      {
        kind: KIND_CHAT,
        content: '',
        tags: withMessageOrderTag(
          [
            ...recipients.map((member): string[] => ['p', member]),
            ['h', group.groupId],
            actionTag,
            ...subjectTags,
            ...(opts.action === 'invite' && groupName != null ? [['subject', groupName]] : []),
          ],
          timestamp.millisecond,
        ),
        created_at: timestamp.createdAt,
      },
      opts.accountPubkey,
    );
    const result = await groupReceiveService.receive({
      accountPubkey: opts.accountPubkey,
      rumor,
      intake: 'local',
      active: true,
      senderBlocked: false,
    });
    if (!result.stored) throw new Error('Could not store group action');
    relayMessageOutbox.wake(opts.accountPubkey);
    return { rumorId: rumor.id! };
  }

  async assertGroupWritable(accountPubkey: string, conversationKey: string): Promise<void> {
    await this.loadWritableGroup(accountPubkey, conversationKey);
  }

  private async loadWritableGroup(accountPubkey: string, conversationKey: string) {
    const [group] = await db
      .select({
        groupId: conversations.groupId,
        name: conversations.name,
        memberPubkeys: conversations.memberPubkeys,
        membersBootstrapEventId: conversations.membersBootstrapEventId,
      })
      .from(conversations)
      .where(
        and(
          eq(conversations.accountPubkey, accountPubkey),
          eq(conversations.conversationKey, conversationKey),
        ),
      )
      .limit(1);
    if (!group?.groupId || !Array.isArray(group.memberPubkeys)) {
      throw new Error('Group not found');
    }
    const memberPubkeys = group.memberPubkeys.filter(isValidMemberPubkey).sort();
    if (!memberPubkeys.includes(accountPubkey)) throw new Error('Group is read-only');
    return {
      groupId: group.groupId,
      name: group.name,
      membersBootstrapEventId: group.membersBootstrapEventId,
      memberPubkeys,
    };
  }

  private async directExpirationTags(
    accountPubkey: string,
    recipients: string[],
    createdAt: number,
  ): Promise<string[][]> {
    const conversationKey = deriveConversationKey(accountPubkey, recipients, accountPubkey);
    return conversationKey ? authoredExpirationTags(accountPubkey, conversationKey, createdAt) : [];
  }

  /** Store the optimistic message and its FIFO job in one transaction. */
  async sendMessage(opts: SendMessageOpts): Promise<{ rumorId: string }> {
    const timestamp = opts.timestamp ?? nextRumorTimestamp();
    const content = normalizeBareNostrUris(opts.content);
    let tags: string[][] = opts.recipientPubkeys.map((recipient) => ['p', recipient]);
    if (opts.extraTags)
      tags.push(
        ...opts.extraTags.filter(
          ([key]) => key !== DISAPPEAR_AFTER_TAG && key !== MESSAGE_EXPIRATION_TAG,
        ),
      );
    if (opts.replyToId) tags.push(['e', opts.replyToId]);
    if (opts.subject) tags.push(['subject', opts.subject]);
    tags.push(
      ...(await this.directExpirationTags(
        opts.accountPubkey,
        opts.recipientPubkeys,
        timestamp.createdAt,
      )),
    );
    tags = withMessageOrderTag(tags, timestamp.millisecond);
    const rumor = buildRumor(
      { kind: KIND_CHAT, content, tags, created_at: timestamp.createdAt },
      opts.accountPubkey,
    );

    await this.storeRumor(rumor, opts.accountPubkey, undefined, undefined, {
      enqueueRelay: true,
      intake: 'local',
    });
    relayMessageOutbox.wake(opts.accountPubkey);
    return { rumorId: rumor.id! };
  }

  /** Forward using the same durable queue as a newly-authored message. */
  async forwardMessage(opts: {
    accountPubkey: string;
    recipientPubkeys: string[];
    kind: number;
    content: string;
    contentTags: string[][];
    replyToId?: string;
    subject?: string;
    timestamp?: RumorTimestamp;
  }): Promise<{ rumorId: string }> {
    const timestamp = opts.timestamp ?? nextRumorTimestamp();
    const routingTags = new Set([
      'p',
      'e',
      'h',
      'subject',
      'action',
      'ms',
      DISAPPEAR_AFTER_TAG,
      MESSAGE_EXPIRATION_TAG,
    ]);
    const expiration =
      opts.kind === KIND_CHAT || opts.kind === KIND_FILE
        ? await this.directExpirationTags(
            opts.accountPubkey,
            opts.recipientPubkeys,
            timestamp.createdAt,
          )
        : [];
    const tags = withMessageOrderTag(
      [
        ...opts.recipientPubkeys.map((recipient) => ['p', recipient]),
        ...opts.contentTags.filter((tag) => !routingTags.has(tag[0])),
        ...(opts.replyToId ? [['e', opts.replyToId]] : []),
        ...(opts.subject ? [['subject', opts.subject]] : []),
        ...expiration,
      ],
      timestamp.millisecond,
    );
    const rumor = buildRumor(
      { kind: opts.kind, content: opts.content, tags, created_at: timestamp.createdAt },
      opts.accountPubkey,
    );

    await this.storeRumor(rumor, opts.accountPubkey, undefined, undefined, {
      enqueueRelay: true,
      intake: 'local',
    });
    relayMessageOutbox.wake(opts.accountPubkey);
    return { rumorId: rumor.id! };
  }

  /** Queue a fresh gift wrap for the selected failed recipient relay targets. */
  async resendToRelays(opts: {
    rumorId: string;
    recipientPubkey: string;
    relayUrls: string[];
  }): Promise<void> {
    if (!this.accountPubkey) throw new Error('DM service not initialized');
    await relayMessageOutbox.enqueueRetryTargets(
      this.accountPubkey,
      opts.rumorId,
      opts.recipientPubkey,
      opts.relayUrls,
    );
  }

  /** Rebuild a delivery that failed before any relay targets were available. */
  async retryMessage(opts: { accountPubkey: string; rumorId: string }): Promise<void> {
    await relayMessageOutbox.enqueueRetryAll(opts.accountPubkey, opts.rumorId);
  }

  /** Resend an own rumor from any device without creating another message. */
  async resendMessage(opts: { accountPubkey: string; rumorId: string }): Promise<void> {
    await relayMessageOutbox.enqueueResend(opts.accountPubkey, opts.rumorId);
  }

  /** Receive an external envelope without starting or replacing a UI session. */
  async receiveGiftWrap(
    giftWrap: Event,
    context: GiftWrapReceiveContext,
    intake: RumorIntake = 'live',
  ): Promise<Rumor[]> {
    if (!context.isCurrent() || !context.encryptionKeypair) return [];
    const receiver = new DmService();
    receiver.accountPubkey = context.accountPubkey;
    receiver.encryptionKeypair = context.encryptionKeypair;
    receiver.activeConversation = context.activeConversation;
    receiver.receivePresence = context.userPresent;
    receiver.receiveCurrentPresence = context.getCurrentPresence;
    receiver.independentReceiver = true;
    for (const relay of normalizeRelayUrls(context.sourceRelays))
      receiver.recordGiftWrapSeen(giftWrap.id, relay);
    await loadBlockedIntoCache(context.accountPubkey);
    return (await receiver.processGiftWrapWithContext(giftWrap, intake, context)) ?? [];
  }

  private enqueueGiftWrap(
    giftWrap: Event,
    intake: RumorIntake,
    syncCursor: ReturnType<typeof peekSyncCursor>,
  ): void {
    this.giftWrapQueue.push({ event: giftWrap, intake, syncCursor });
    if (!this.drainingGiftWraps) void this.drainGiftWrapQueue();
  }

  /** Process the queue in small batches, yielding to the event loop between
   * batches so taps and rendering aren't starved during a large replay burst. */
  private async drainGiftWrapQueue(): Promise<void> {
    if (this.drainingGiftWraps) return;
    this.drainingGiftWraps = true;
    try {
      while (this.giftWrapQueue.length > 0) {
        const { event, intake, syncCursor } = this.giftWrapQueue.shift()!;
        try {
          await this.processGiftWrap(event, intake, syncCursor);
        } catch (error) {
          // A transient database or adapter failure must not reject the detached
          // drain promise or prevent later envelopes from being processed.
          console.warn('[dm] Failed to process an incoming envelope.', error);
        }
        // One gift wrap can already include sync SQLite + crypto; yield after
        // every message so a replay burst cannot monopolize the JS thread.
        await yieldToUi();
      }
    } finally {
      this.drainingGiftWraps = false;
    }
  }

  /**
   * Unwrap + store one gift wrap, **skipping decryption for ids we've already
   * processed** (dedup). NIP-44 + schnorr decryption is the expensive part, and
   * relays replay the same wraps on every connect; the id check is a cheap PK
   * lookup that avoids redoing it. Verified seals without an n tag are marked
   * processed without decrypting their content. Failed decryption stays retryable
   * when another device has rotated to a key not yet synchronized locally.
   */
  private processGiftWrap(
    giftWrap: Event,
    intake: RumorIntake,
    syncCursor?: ReturnType<typeof peekSyncCursor>,
    history?: HistoryOptions,
  ): Promise<Rumor[] | null> {
    const accountPubkey = this.accountPubkey;
    if (!accountPubkey) return Promise.resolve(null);
    const epoch = this.syncEpoch;
    const task = this.processGiftWrapWithContext(
      giftWrap,
      intake,
      {
        accountPubkey,
        encryptionKeypair: this.encryptionKeypair,
        sourceRelays: Array.from(this.giftWrapSeenOn.get(giftWrap.id)?.relays ?? []),
        userPresent: !platform.notifications.shouldNotifyNow(),
        activeConversation: this.activeConversation,
        isCurrent: () => this.syncEpoch === epoch && this.accountPubkey === accountPubkey,
      },
      syncCursor,
      history,
    );
    this.inFlightGiftWrapTasks.add(task);
    const forget = () => this.inFlightGiftWrapTasks.delete(task);
    task.then(forget, forget);
    return task;
  }

  private markProcessedGiftWrap(id: string, accountPubkey: string): Promise<void> {
    return this.independentReceiver
      ? markGiftWrapProcessed(id, accountPubkey, true)
      : markGiftWrapProcessed(id, accountPubkey);
  }

  private async processGiftWrapWithContext(
    giftWrap: Event,
    intake: RumorIntake,
    context: GiftWrapReceiveContext,
    syncCursor?: ReturnType<typeof peekSyncCursor>,
    history?: HistoryOptions,
  ): Promise<Rumor[] | null> {
    const { previewSince, backfill } = history ?? {};
    const profile = createPerfSpan('dm.processGiftWrap', { kind: giftWrap.kind });
    let outcome = 'unknown';
    try {
      const { accountPubkey, encryptionKeypair, isCurrent } = context;
      if (!encryptionKeypair || !accountPubkey) {
        outcome = 'not-ready';
        return null;
      }
      if (this.independentReceiver && !(await canReceiveForAccount(accountPubkey))) {
        outcome = 'account-unavailable';
        return null;
      }
      const alreadyProcessed = await profileAsync(profile, 'db.isProcessed', () =>
        isGiftWrapProcessed(giftWrap.id, accountPubkey),
      );
      if (!isCurrent()) {
        outcome = 'stale';
        return null;
      }
      if (alreadyProcessed) {
        backfill?.reset();
        outcome = 'duplicate';
        return null;
      }
      if (!giftWrap.tags?.some((tag) => tag[0] === 'p' && tag[1] === accountPubkey)) {
        outcome = 'wrong-recipient';
        return null;
      }
      const failure = this.failedGiftWraps.get(giftWrap.id);
      if (failure) {
        // A different relay or a forward scan may have tried this envelope first.
        backfill?.observe(giftWrap, failure);
        outcome = 'failed-in-session';
        return null;
      }
      // The vault owns current/history selection and keeps both decryptions on the same key.
      const unwrap = await profileAsync(profile, 'crypto.unwrapGiftWrap', () =>
        unwrapGiftWrapForAccount(giftWrap, accountPubkey, profile),
      );
      if (!isCurrent()) {
        outcome = 'stale';
        return null;
      }
      backfill?.observe(giftWrap, unwrap);
      if (unwrap.status === 'failed') {
        // Missing or rotated keys are retryable; an unsuccessful decode is not completion.
        this.failedGiftWraps.set(giftWrap.id, unwrap);
        if (this.failedGiftWraps.size > GIFT_WRAP_SEEN_LIMIT) {
          this.failedGiftWraps.delete(this.failedGiftWraps.keys().next().value!);
        }
        outcome = 'decrypt-failed';
        return null;
      }
      if (unwrap.status !== 'decrypted') {
        await profileAsync(profile, 'db.markProcessed', () =>
          this.markProcessedGiftWrap(giftWrap.id, accountPubkey),
        );
        outcome = unwrap.reason;
        return null;
      }
      const { rumor, senderEncryptionPubkey } = unwrap.value;
      if (isRumorTooFarInFuture(rumor)) {
        await profileAsync(profile, 'db.markProcessed', () =>
          this.markProcessedGiftWrap(giftWrap.id, accountPubkey),
        );
        outcome = 'future-rumor';
        return null;
      }
      let stored: Rumor[] | null = null;
      const deletion = rumor.kind === KIND_MESSAGE_DELETION;
      // Enqueue an authenticated deletion before metadata I/O so a
      // concurrent relay cannot overtake it with the target.
      if (deletion) {
        await this.applyMessageDeletion(
          accountPubkey,
          withUserDeletionSource(rumor, accountPubkey),
          true,
          isCurrent,
        );
        if (!isCurrent()) {
          outcome = 'stale';
          return null;
        }
      }
      const blocked = profileSync(profile, 'block.isBlocked', () =>
        isBlocked(accountPubkey, rumor.pubkey),
      );
      if (!blocked && rumor.pubkey !== accountPubkey) {
        // The decoder verified the identity-signed seal and bound it to this
        // rumor author. Advance the account-scoped reply key by authenticated
        // message order, never by relay arrival order.
        await profileAsync(profile, 'db.rememberSenderKey', () =>
          observedPeerKeyService.rememberVerifiedSealKey({
            peerPubkey: rumor.pubkey,
            encryptionPubkey: senderEncryptionPubkey,
            evidenceId: rumor.id!,
            evidenceCreatedAt: messageOrderAt(rumor),
          }),
        );
      }
      if (!isCurrent()) {
        outcome = 'stale';
        return null;
      }
      if (deletion) {
        await this.markProcessedGiftWrap(giftWrap.id, accountPubkey);
        outcome = 'message-deletion';
        return null;
      }
      // Capture which relays delivered this gift wrap before routing the inner
      // rumor. Group and direct storage both persist this same source snapshot.
      const entry = this.giftWrapSeenOn.get(giftWrap.id);
      if (entry) {
        entry.rumorId = rumor.id;
        this.rumorToGiftWrap.set(rumor.id!, giftWrap.id);
      }
      const sourceRelays = entry ? Array.from(entry.relays) : context.sourceRelays;
      // Gift wraps can be backdated. Compare the authenticated inner event
      // to the previous forward checkpoint, outside the history overlap.
      const recoveryPreview =
        intake === 'history' &&
        rumor.kind === KIND_REACTION &&
        previewSince !== undefined &&
        messageOrderAt(rumor) >= previewSince * 1000;
      const groupId = firstGroupId(rumor.tags);
      if (groupId) {
        const conversationKey = groupConversationKey(groupId);
        const groupResult = await groupReceiveService.receive({
          accountPubkey,
          rumor,
          sourceRelays,
          intake,
          userPresent: context.userPresent,
          reactionPresence: () => this.currentReactionPresence(),
          ...(recoveryPreview ? { recoveryPreview } : {}),
          active: this.isConversationActive(accountPubkey, conversationKey),
          senderBlocked: blocked,
          checkAccountOwnership: this.independentReceiver,
          isCurrent,
          syncCursor,
        });
        if (groupResult.handled) {
          if ((groupResult.stored || groupResult.promoted.length > 0) && isCurrent()) {
            const visibleRumors = Array.from(
              new Map(
                [...(groupResult.stored ? [rumor] : []), ...groupResult.promoted].map((visible) => [
                  visible.id!,
                  visible,
                ]),
              ).values(),
            ).filter((visible) => !groupResult.hiddenIds?.has(visible.id));
            if (intake !== 'history' && intake !== 'archive') {
              for (const visible of visibleRumors) {
                for (const listener of this.listeners) listener.onNewMessage?.(visible);
              }
            }
            if (visibleRumors.length > 0) stored = visibleRumors;
          }
          if (!isCurrent()) {
            outcome = 'stale';
            return null;
          }
          await profileAsync(profile, 'db.markProcessed', () =>
            this.markProcessedGiftWrap(giftWrap.id, accountPubkey),
          );
          outcome = stored ? 'stored-group' : 'group-dropped-or-pending';
          return stored;
        }
      }
      // Drop messages from blocked senders before they ever reach the store —
      // never saved, never surfaced. Our own self-copies carry our pubkey (never
      // blocked), so outgoing sync is unaffected. Marked processed so we don't
      // re-attempt decryption on every relay replay.
      if (blocked) {
        await profileAsync(profile, 'db.markProcessed', () =>
          this.markProcessedGiftWrap(giftWrap.id, accountPubkey),
        );
        outcome = 'blocked';
        return null;
      }
      // Capture which relays delivered this gift wrap, so the message-info drawer
      // can show "received from". Bridge the wrap id (what `receivedEvent` keys
      // by) to the rumor id (what the UI looks up) so relays that arrive *after*
      // this first store still union into the live "received from" set.
      const inserted = await this.storeRumor(rumor, accountPubkey, sourceRelays, profile, {
        intake,
        isCurrent,
        ...(recoveryPreview ? { recoveryPreview } : {}),
      });
      if (inserted === true && isCurrent()) {
        if (intake !== 'history' && intake !== 'archive') {
          for (const l of this.listeners) l.onNewMessage?.(rumor);
        }
        stored = [rumor];
      }
      if (!isCurrent()) {
        outcome = 'stale';
        return null;
      }
      await profileAsync(profile, 'db.markProcessed', () =>
        this.markProcessedGiftWrap(giftWrap.id, accountPubkey),
      );
      // The freshly-stored rumor (or null when re-seen/blocked/undecryptable) lets
      // the background poll count how many *new* messages to notify about.
      outcome = stored
        ? 'stored'
        : inserted === 'hidden'
          ? 'stored-hidden'
          : 'duplicate-or-unsupported';
      return stored;
    } finally {
      profile?.end({ result: outcome });
    }
  }

  /**
   * Background notification recovery over a fixed recent overlap window.
   * Refresh routing and keys first, then page each relay independently through
   * the isolated receiver. This never starts history backfill or advances its
   * cursors. Already-processed IDs skip decryption; freshly stored rumors go to
   * the notification service's shared filtering and aggregation funnel.
   */
  async pollForNotifications(
    accountPubkey: string,
    options: { abort?: AbortSignal } = {},
  ): Promise<Rumor[]> {
    const session = receiveSessionStore.getState();
    if (session.status === 'key-required' && session.accountPubkey === accountPubkey) {
      throw new MessagingKeySyncRequiredError(session.encryptionPubkey);
    }
    // A periodic task must never bypass a foreground preparation or resurrect
    // its receiver with stale local keys. Use an isolated, cancellable receiver
    // so a cold poll cannot overwrite a live/init session across async reads.
    if (this.initializingAccountPubkey || options.abort?.aborted) return [];
    if (this.accountPubkey && this.accountPubkey !== accountPubkey) return [];
    // Healthy live intake already receives new messages; history coverage and
    // earlier disconnects do not justify a concurrent notification scan.
    if (this.accountPubkey === accountPubkey && relayPool.hasHealthySubscription('dm.live'))
      return [];
    const epoch = this.syncEpoch;
    const receiver = new DmService();
    const controller = new AbortController();
    this.notificationPolls.add(controller);
    controller.signal.addEventListener(
      'abort',
      () => {
        receiver.syncEpoch++;
        receiver.accountPubkey = null;
        receiver.encryptionKeypair = null;
      },
      { once: true },
    );
    const cancel = () => controller.abort();
    const sessionSignal = this.receiveAbort?.signal;
    options.abort?.addEventListener('abort', cancel, { once: true });
    sessionSignal?.addEventListener('abort', cancel, { once: true });
    const isCurrent = () => !controller.signal.aborted && this.syncEpoch === epoch;
    let stopKeyWatch: (() => void) | undefined;
    let changedKey: string | null = null;
    try {
      const signer = await buildSigner(accountPubkey);
      const signAuth = (event: EventTemplate) => signer.signEvent(event);
      const metadata = await resolveMessagingMetadata(accountPubkey, {
        signAuth,
        abort: controller.signal,
      });
      const currentKey = await loadEncryptionKeypair(accountPubkey);
      if (!isCurrent()) return [];
      if (this.accountPubkey === accountPubkey && metadata.announcement) {
        const changed = this.handleEncryptionKeyAnnouncement(metadata.announcement);
        if (changed) throw new MessagingKeySyncRequiredError(changed);
      }
      const remote = metadata.announcement && getEncryptionPubkeyFromEvent(metadata.announcement);
      const haveRemote =
        !remote ||
        remote === currentKey?.pubkey ||
        (currentKey !== null && (await hasEncryptionKey(accountPubkey, remote)));
      if (!isCurrent()) return [];
      if (remote && !haveRemote) {
        this.pauseForKeySync(accountPubkey, remote);
        throw new MessagingKeySyncRequiredError(remote);
      }
      if (!currentKey) return [];
      await loadBlockedIntoCache(accountPubkey);
      if (!isCurrent()) return [];
      configureSyncRelays(accountPubkey, metadata.dmRelays);
      receiver.accountPubkey = accountPubkey;
      receiver.encryptionKeypair = currentKey;
      receiver.activeConversation = this.activeConversation;
      receiver.receiveCurrentPresence = () => this.currentReactionPresence();
      if (this.accountPubkey !== accountPubkey) {
        // Cold workers have no self-event stream. Keep key invalidation active
        // throughout paging, including a rotation after the metadata snapshot.
        let latest = metadata.announcement;
        const initialKey = remote ?? currentKey.pubkey;
        stopKeyWatch = relayPool.subscribe({
          label: 'dm.notification-key-watch',
          relays:
            metadata.announcementRelays.length > 0
              ? metadata.announcementRelays
              : metadata.dmRelays,
          filter: { kinds: [KIND_ENCRYPTION_KEY_ANNOUNCEMENT], authors: [accountPubkey], limit: 1 },
          signAuth,
          abort: controller.signal,
          onEvent: (event) => {
            if (
              !isCurrent() ||
              event.pubkey !== accountPubkey ||
              !isNewerAnnouncement(event, latest) ||
              !isValidKeyAnnouncement(event)
            )
              return;
            const pubkey = getEncryptionPubkeyFromEvent(event);
            if (!pubkey) return;
            latest = event;
            if (pubkey === initialKey) return;
            changedKey = pubkey;
            this.pauseForKeySync(accountPubkey, pubkey);
          },
        });
      }
      const stored: Rumor[] = [];
      const until = Math.floor(Date.now() / 1000);
      const interrupted = await pollRecentGiftWraps({
        accountPubkey,
        relays: metadata.dmRelays,
        since: Math.max(0, until - FORWARD_OVERLAP_SECONDS),
        until,
        abort: controller.signal,
        isCurrent,
        signAuth,
        onReceived: (relayUrl, id) => receiver.recordGiftWrapSeen(id, relayUrl),
        onEvent: async (event) => {
          if (!isCurrent()) return;
          const task = receiver.processGiftWrap(event, 'recovery');
          this.inFlightGiftWrapTasks.add(task);
          let rumors: Rumor[] | null;
          try {
            rumors = await task;
          } finally {
            this.inFlightGiftWrapTasks.delete(task);
          }
          if (!isCurrent()) return;
          if (rumors) stored.push(...rumors);
          await yieldToUi();
        },
      });
      if (changedKey) throw new MessagingKeySyncRequiredError(changedKey);
      if (isCurrent() && interrupted.length > 0) {
        console.warn('[DM] Notification window incomplete; retry on the next poll', interrupted);
      }
      return stored;
    } finally {
      stopKeyWatch?.();
      cancel();
      this.notificationPolls.delete(controller);
      options.abort?.removeEventListener('abort', cancel);
      sessionSignal?.removeEventListener('abort', cancel);
    }
  }

  /** Recover reconnect arrivals without advancing history cursors or checkpoints.
   * One task per relay coalesces reconnects; a later reconnect requests another
   * pass inside that task so a fixed earlier cutoff cannot hide the new gap. */
  private startRelayReconnectRecovery(relayUrl: string): void {
    const existing = this.reconnectRecoveryTasks.get(relayUrl);
    if (existing) {
      existing.revision++;
      return;
    }
    const accountPubkey = this.accountPubkey;
    const signAuth = this.signAuth;
    const abort = this.receiveAbort?.signal;
    if (!accountPubkey || !signAuth || !abort || abort.aborted) return;
    const epoch = this.syncEpoch;
    const isCurrent = () => this.syncEpoch === epoch && !abort.aborted;
    const recovery = { revision: 0 };
    const since = Math.max(0, Math.floor(Date.now() / 1000) - FORWARD_OVERLAP_SECONDS);
    // Queue the work after registering it so synchronous relay callbacks cannot
    // admit a second task for the same replica.
    const task = Promise.resolve()
      .then(async () => {
        while (isCurrent()) {
          const revision = recovery.revision;
          const interrupted = await pollRecentGiftWraps({
            label: 'dm.reconnect-recovery',
            accountPubkey,
            relays: [relayUrl],
            since,
            until: Math.floor(Date.now() / 1000),
            abort,
            isCurrent,
            signAuth,
            onReceived: (url, id) => this.recordGiftWrapSeen(id, url),
            onEvent: async (event) => {
              if (!isCurrent()) return;
              await this.processGiftWrap(event, 'recovery', peekSyncCursor(accountPubkey));
              await yieldToUi();
            },
          });
          if (!isCurrent()) return;
          if (recovery.revision !== revision) continue;
          if (interrupted.length > 0) {
            console.warn(
              '[dm] Reconnect recovery incomplete; retry on the next reconnect or history scan.',
              relayUrl,
            );
          }
          return;
        }
      })
      .catch((error: unknown) => {
        if (isCurrent()) console.warn('[dm] Reconnect recovery failed.', relayUrl, error);
      })
      .finally(() => {
        this.inFlightReconnectTasks.delete(task);
        if (this.reconnectRecoveryTasks.get(relayUrl) === recovery)
          this.reconnectRecoveryTasks.delete(relayUrl);
      });
    this.reconnectRecoveryTasks.set(relayUrl, recovery);
    this.inFlightReconnectTasks.add(task);
  }

  /** Record (idempotently) that `relayUrl` delivered the gift wrap `giftWrapId`.
   * Fires for every relay's delivery — including ones arriving after the first,
   * which `onEvent` dedups away — so the source-relay set becomes a true union. */
  private recordGiftWrapSeen(giftWrapId: string, relayUrl: string): void {
    const existing = this.giftWrapSeenOn.get(giftWrapId);
    if (existing) {
      if (existing.relays.has(relayUrl)) return; // already counted
      existing.relays.add(relayUrl);
      // A relay arriving *after* the first store grew the set. The store wrote a
      // one-time snapshot, so without re-persisting here the new relay would live
      // only in memory and vanish on restart (leaving the DB stuck at the first
      // relay). Persist the grown union so source_relays only ever grows. Only
      // once stored (rumorId known); pre-store growth is folded into the snapshot.
      // The wrap was delivered to (and stored under) the active account — scope
      // the write-back to it so it touches only that account's copy.
      if (existing.rumorId && this.accountPubkey) {
        void this.persistSourceRelays(
          this.accountPubkey,
          existing.rumorId,
          Array.from(existing.relays),
        );
      }
      return;
    }
    this.giftWrapSeenOn.set(giftWrapId, { relays: new Set([relayUrl]), at: Date.now() });
    if (this.giftWrapSeenOn.size > GIFT_WRAP_SEEN_LIMIT) this.pruneGiftWrapSeen();
  }

  /** Overwrite a stored message's `source_relays` with the grown union. Safe as a
   * plain overwrite (not a union with the DB): write-back only fires for a wrap
   * stored *this* session, whose in-memory set is monotonically growing — a
   * re-delivered, already-processed wrap short-circuits before it gets a
   * `rumorId`, so a prior session's persisted set is never overwritten. */
  private async persistSourceRelays(
    accountPubkey: string,
    rumorId: string,
    relays: string[],
  ): Promise<void> {
    try {
      await db
        .update(messages)
        .set({ sourceRelays: relays })
        .where(and(eq(messages.accountPubkey, accountPubkey), eq(messages.id, rumorId)));
    } catch {
      // Best-effort: a failed write just retries on the next relay delivery.
    }
  }

  /** Drop source-relay records older than the max age. Triggered only when the
   * map crosses its cap, so it's driven by activity (no wall-clock timer that a
   * backgrounded JS thread couldn't run) and never wipes a still-fresh entry. */
  private pruneGiftWrapSeen(): void {
    const cutoff = Date.now() - GIFT_WRAP_SEEN_MAX_AGE_MS;
    for (const [id, e] of this.giftWrapSeenOn) {
      if (e.at < cutoff) {
        this.giftWrapSeenOn.delete(id);
        if (e.rumorId) this.rumorToGiftWrap.delete(e.rumorId);
      }
    }
  }

  /** Relays an incoming message (by rumor id) has been delivered from this
   * session — the live union the message-info drawer adds on top of the row's
   * persisted `source_relays`, so relays that reported after first sight show.
   * Empty once the entry ages out (the persisted snapshot remains the floor). */
  getReceivedFromRelays(rumorId: string): string[] {
    const giftWrapId = this.rumorToGiftWrap.get(rumorId);
    if (!giftWrapId) return [];
    const entry = this.giftWrapSeenOn.get(giftWrapId);
    return entry ? Array.from(entry.relays) : [];
  }

  /** Every relay owns a task, durable frontiers, and retry backoff. Foreground
   * starts work; an admitted pass may finish after backgrounding. */
  private startHistoryBackfill(skipRecentForward = false): void {
    if (
      platform.appState.currentState() !== 'active' ||
      !this.accountPubkey ||
      !this.dmLiveSubUnsub
    )
      return;
    this.historyStartRequested = true;
    this.skipRecentForwardOnReady = skipRecentForward;
    for (const relayUrl of this.dmRelays)
      this.startRelayHistoryBackfill(relayUrl, skipRecentForward);
  }

  private startRelayHistoryBackfill(relayUrl: string, skipRecentForward = false): void {
    if (
      platform.appState.currentState() !== 'active' ||
      !this.accountPubkey ||
      !this.dmLiveSubUnsub ||
      !this.liveReadyRelays.has(relayUrl) ||
      this.historyBackfillTasks.has(relayUrl)
    )
      return;
    const retry = this.historyRetryTimers.get(relayUrl);
    if (retry) clearTimeout(retry);
    this.historyRetryTimers.delete(relayUrl);
    const accountPubkey = this.accountPubkey;
    const epoch = this.syncEpoch;
    const through = Math.floor(Date.now() / 1000);
    this.historyCompletedRelays.delete(relayUrl);
    syncStatusStore.getState().setBackfilling(true);
    const task = this.backfillRelayHistory(
      accountPubkey,
      relayUrl,
      epoch,
      through,
      skipRecentForward,
    )
      .then((complete) => {
        if (this.syncEpoch !== epoch) return;
        if (complete) {
          this.historyCompletedRelays.add(relayUrl);
          this.historyRetryAttempts.delete(relayUrl);
        } else {
          this.scheduleHistoryRetry(relayUrl, epoch);
        }
      })
      .catch((error: unknown) => {
        if (this.syncEpoch !== epoch) return;
        console.warn(
          '[dm] Relay history backfill failed; its cursor will resume.',
          relayUrl,
          error,
        );
        this.scheduleHistoryRetry(relayUrl, epoch);
      })
      .finally(() => {
        this.inFlightHistoryTasks.delete(task);
        if (this.syncEpoch !== epoch || this.historyBackfillTasks.get(relayUrl) !== task) return;
        this.historyBackfillTasks.delete(relayUrl);
        syncStatusStore.getState().setBackfilling(this.historyBackfillTasks.size > 0);
        const historyBackfillComplete = this.dmRelays.every((url) =>
          this.historyCompletedRelays.has(url),
        );
        const coverage = peekSyncCursor(accountPubkey);
        if (
          historyBackfillComplete &&
          coverage?.backwardUntil === BACKFILL_DONE &&
          coverage.forwardSince !== null
        ) {
          return groupReceiveService
            .finalizeCoveredHistory(accountPubkey, coverage.forwardSince)
            .catch((error) =>
              console.warn('[dm] Failed to finalize covered group history.', error),
            );
        }
      });
    this.historyBackfillTasks.set(relayUrl, task);
    this.inFlightHistoryTasks.add(task);
  }

  private scheduleHistoryRetry(relayUrl: string, epoch: number): void {
    const attempt = this.historyRetryAttempts.get(relayUrl) ?? 0;
    this.historyRetryAttempts.set(relayUrl, Math.min(attempt + 1, 6));
    const timer = setTimeout(
      () => {
        this.historyRetryTimers.delete(relayUrl);
        if (this.syncEpoch === epoch) this.startRelayHistoryBackfill(relayUrl);
      },
      Math.min(60_000, 1000 * 2 ** attempt),
    );
    this.historyRetryTimers.set(relayUrl, timer);
  }

  /** Recover this relay's recent gap before its deep history. Another relay's
   * successes never advance either frontier. Unknown legacy coverage is scanned
   * once from the start; persisted processed IDs skip redundant decryption. */
  private async backfillRelayHistory(
    accountPubkey: string,
    relayUrl: string,
    epoch: number,
    through: number,
    skipRecentForward: boolean,
  ): Promise<boolean> {
    const cursor = await getRelaySyncCursor(accountPubkey, relayUrl);
    if (this.syncEpoch !== epoch) return false;
    // Only foreground re-entry is throttled. Initial startup, interrupted
    // forward windows, and unfinished deep history still recover immediately.
    const recent =
      skipRecentForward &&
      cursor.forwardSince !== null &&
      through >= cursor.forwardSince &&
      through - cursor.forwardSince < FOREGROUND_HISTORY_INTERVAL_SECONDS;
    const skipForward = recent && !(await getPendingForwardScan(accountPubkey, relayUrl));
    if (this.syncEpoch !== epoch) return false;
    const forwardComplete =
      skipForward ||
      (await this.recoverForwardHistory(
        accountPubkey,
        relayUrl,
        cursor.forwardSince,
        through,
        epoch,
      ));
    // Deep history shares the processed IDs and could claim an overlapping
    // reaction before forward recovery has a chance to surface its preview.
    if (this.syncEpoch !== epoch || !forwardComplete) return false;
    if (cursor.backwardUntil === BACKFILL_DONE) return true;

    const backward = await this.drainWindow(
      accountPubkey,
      relayUrl,
      cursor.backwardUntil ?? through,
      BACKFILL_DONE,
      epoch,
      (until) => setBackwardUntil(accountPubkey, relayUrl, until),
      { backfill: new BackfillFailures() },
    );
    if (this.syncEpoch !== epoch || backward !== 'drained') return false;
    await setBackwardUntil(accountPubkey, relayUrl, BACKFILL_DONE);
    return this.syncEpoch === epoch;
  }

  /** Finish a durable fixed window before admitting the next recent gap.
   * Checkpoints never claim complete coverage; only the final atomic commit
   * moves the watermark. Live intake remains independent of this scan. */
  private async recoverForwardHistory(
    accountPubkey: string,
    relayUrl: string,
    forwardSince: number | null,
    through: number,
    epoch: number,
  ): Promise<boolean> {
    let scan = await getPendingForwardScan(accountPubkey, relayUrl);
    while (this.syncEpoch === epoch) {
      if (!scan) {
        scan = {
          through,
          floor:
            forwardSince === null
              ? through
              : Math.max(BACKFILL_DONE, forwardSince - FORWARD_OVERLAP_SECONDS),
          nextUntil: through,
        };
        // Persist the fixed bounds before the first request, including the
        // initial anchor whose earlier range belongs to deep history.
        await setPendingForwardScan(accountPubkey, relayUrl, scan);
        if (this.syncEpoch !== epoch) return false;
      }
      const window = scan;
      // The first anchor has no forward range; deep history covers its past.
      const result =
        window.floor === window.through
          ? 'drained'
          : await this.drainWindow(
              accountPubkey,
              relayUrl,
              window.nextUntil,
              window.floor,
              epoch,
              (nextUntil) =>
                setPendingForwardScan(accountPubkey, relayUrl, { ...window, nextUntil }),
              { previewSince: forwardSince ?? undefined },
            );
      if (this.syncEpoch !== epoch || result !== 'drained') return false;
      await setForwardSince(accountPubkey, relayUrl, window.through);
      if (this.syncEpoch !== epoch) return false;
      if (window.through >= through) return true;
      // Catch up only to this pass's fixed cutoff, so a busy relay cannot keep
      // extending the task indefinitely and starve deep history.
      forwardSince = window.through;
      scan = null;
    }
    return false;
  }

  private async persistHistoryPage(
    page: Event[],
    epoch: number,
    previewSince?: number,
    backfill?: BackfillFailures,
  ): Promise<void> {
    const processedIds = await getProcessedGiftWrapIds(page.map((event) => event.id));
    for (const event of page) {
      if (this.syncEpoch !== epoch) return;
      if (backfill?.seen(event)) continue;
      if (processedIds.has(event.id)) {
        // Processed IDs include readable wraps from other relays and local sends.
        backfill?.reset();
        continue;
      }
      await this.processGiftWrap(event, 'history', undefined, { previewSince, backfill });
      if (backfill?.done) return;
      await yieldToUi();
    }
  }

  /** Page only one replica, with bounded memory and a UI yield per new envelope.
   * Wire and timeout EOSE finish a page; CLOSED and failed connections do not.
   * Re-read a timestamp boundary with a fixed page size before crossing it. */
  private async drainWindow(
    accountPubkey: string,
    relayUrl: string,
    until: number,
    floor: number,
    epoch: number,
    onPageAdvance: (until: number) => void | Promise<void>,
    { previewSince, backfill }: HistoryOptions,
  ): Promise<'drained' | 'interrupted' | 'aborted'> {
    while (this.syncEpoch === epoch && until >= floor) {
      const result = await readGiftWrapPage({
        label: 'dm.backfill',
        accountPubkey,
        relayUrl,
        since: floor,
        until,
        abort: this.receiveAbort?.signal,
        isCurrent: () => this.syncEpoch === epoch,
        signAuth: this.signAuth ?? undefined,
        onReceived: (url, id) => this.recordGiftWrapSeen(id, url),
        onPage: (page, completed) =>
          this.persistHistoryPage(page, epoch, previewSince, completed ? backfill : undefined),
      });
      if (result.status !== 'page') return result.status;
      if (backfill?.done) return 'drained';
      until = result.nextUntil;
      await onPageAdvance(until);
    }
    return this.syncEpoch === epoch ? 'drained' : 'aborted';
  }

  private async handleClientKeyAnnouncement(event: Event): Promise<void> {
    if (!this.accountPubkey) return;
    const clientPubkey = getClientPubkeyFromEvent(event);
    if (!clientPubkey) return;
    if (this.fulfilledSyncRequestClients.has(clientPubkey)) {
      await persistSyncRequestProcessed(this.accountPubkey, event.id);
      return;
    }
    // Skip anything already handled: a peer request we sent/dismissed, or one we
    // issued ourselves — the requesting device persists its own 4454 id, the only
    // way to recognise it after the transfer succeeds and we re-init (the
    // ephemeral client key it announced with is gone by then).
    if (await isSyncRequestProcessed(this.accountPubkey, event.id)) return;
    // A 4455 may arrive while the durable processed-id lookup is in flight.
    // Recheck before surfacing the approval so relay ordering cannot briefly
    // show a request that another device already fulfilled.
    if (this.fulfilledSyncRequestClients.has(clientPubkey)) {
      await persistSyncRequestProcessed(this.accountPubkey, event.id);
      return;
    }
    for (const l of this.syncRequestListeners) l(event);
  }

  private handleKeyTransfer(event: Event): void {
    for (const pubkey of getPTags(event.tags)) {
      this.fulfilledSyncRequestClients.add(pubkey);
    }
    for (const l of this.keyTransferListeners) l(event);
  }

  handleEncryptionKeyAnnouncement(event: Event): string | null {
    if (event.pubkey !== this.accountPubkey || !isValidKeyAnnouncement(event)) return null;
    if (!this.encryptionKeypair || !isNewerAnnouncement(event, this.latestKeyAnnouncement))
      return null;
    const previousPubkey =
      this.latestKeyAnnouncement && getEncryptionPubkeyFromEvent(this.latestKeyAnnouncement);
    this.latestKeyAnnouncement = event;
    const newPubkey = getEncryptionPubkeyFromEvent(event);
    if (!newPubkey || newPubkey === previousPubkey || newPubkey === this.encryptionKeypair.pubkey)
      return null;
    this.pauseForKeySync(this.accountPubkey!, newPubkey);
    return newPubkey;
  }

  /** Close message subscriptions and cancel queued/in-flight reads synchronously,
   * before any UI listener or storage await can delay the key-transfer gate. */
  private pauseForKeySync(accountPubkey: string, newPubkey: string): void {
    this.destroy();
    relayPool.destroy();
    receiveSessionStore.setState(
      {
        status: 'key-required',
        accountPubkey,
        encryptionPubkey: newPubkey,
      },
      true,
    );
    for (const listener of this.encryptionKeyChangedListeners) listener(newPubkey);
  }

  /** Rebuild the active session from committed routing after a short debounce. */
  private scheduleRelayListReinit(): void {
    if (this.relayListReinitTimer) clearTimeout(this.relayListReinitTimer);
    const epoch = this.syncEpoch;
    const reinit = () => {
      this.relayListReinitTimer = null;
      if (epoch !== this.syncEpoch || !this.accountPubkey) return;
      void this.reinitWithFreshRelayLists(epoch).catch((error) =>
        console.warn('[DM] Could not refresh relay subscriptions.', error),
      );
    };
    // Background RN timers may be suspended, so apply committed routing now.
    if (platform.appState.currentState() !== 'active') reinit();
    else this.relayListReinitTimer = setTimeout(reinit, 1500);
  }

  /** Apply locally saved routing to the active or initializing messaging session. */
  refreshRelayConfiguration(accountPubkey: string): void {
    if (this.initializingAccountPubkey === accountPubkey) {
      this.deferredRelayReinit = true;
      return;
    }
    const session = receiveSessionStore.getState();
    if (
      session.status === 'ready' &&
      session.accountPubkey === accountPubkey &&
      this.accountPubkey === accountPubkey
    ) {
      this.scheduleRelayListReinit();
    }
  }

  private async reinitWithFreshRelayLists(epoch: number): Promise<void> {
    const accountPubkey = this.accountPubkey;
    if (!accountPubkey) return;
    const [dmRelays, localWriteRelays] = await Promise.all([
      loadAccountDmRelays(accountPubkey),
      loadLocalWriteRelays(accountPubkey),
    ]);
    if (epoch !== this.syncEpoch || this.accountPubkey !== accountPubkey) return;
    const metadata = {
      accountPubkey,
      dmRelays,
      announcement: this.latestKeyAnnouncement,
      announcementRelays: [],
    };
    await this.init({ accountPubkey, dmRelays, metadata, localWriteRelays });
  }

  /** Import one bounded batch of decrypted rumors, reusing the live save path.
   * The caller streams large archives in batches; last-message selection is
   * order-aware, so the file need not be held and globally sorted in memory. */
  async importRumors(
    accountPubkey: string,
    rumors: Rumor[],
  ): Promise<{ inserted: number; existing: number; invalid: number }> {
    const valid = rumors
      .filter(
        (r) =>
          r && typeof r.id === 'string' && typeof r.kind === 'number' && !isRumorTooFarInFuture(r),
      )
      .sort((a, b) => messageOrderAt(a) - messageOrderAt(b) || b.id.localeCompare(a.id));
    let inserted = 0;
    let existing = 0;
    let unsupported = 0;
    for (const rumor of valid) {
      if (rumor.kind === KIND_MESSAGE_DELETION) {
        const result = await this.applyMessageDeletion(
          accountPubkey,
          rumor,
          isSelfAddressedMessageDeletion(rumor, accountPubkey),
        );
        if (result === true) inserted += 1;
        else if (result === false) existing += 1;
        else unsupported += 1;
        continue;
      }
      const groupId = firstGroupId(rumor.tags);
      if (groupId) {
        const result = await groupReceiveService.receive({
          accountPubkey,
          rumor,
          intake: 'archive',
          active: false,
          senderBlocked: false,
        });
        if (result.stored) inserted += 1;
        else if (result.handled) existing += 1;
        else unsupported += 1;
        continue;
      }
      const result = await this.storeRumor(rumor, accountPubkey, undefined, undefined, {
        intake: 'archive',
      });
      if (result === true || result === 'hidden') inserted += 1;
      else if (result === false) existing += 1;
      else unsupported += 1;
    }
    return {
      inserted,
      existing,
      invalid: rumors.length - valid.length + unsupported,
    };
  }

  /** Insert rumor + participants + update per-account conversation row. */
  private async storeRumor(
    rumor: Rumor,
    accountPubkey: string,
    sourceRelays?: string[],
    profile?: PerfSpan | null,
    options: {
      enqueueRelay?: boolean;
      intake: RumorIntake;
      isCurrent?: () => boolean;
      recoveryPreview?: boolean;
    } = { intake: 'live' },
  ): Promise<boolean | 'hidden' | null> {
    const pTags = getPTags(rumor.tags);
    const conversationKey = profileSync(profile, 'store.deriveConversation', () =>
      deriveConversationKey(rumor.pubkey, pTags, accountPubkey),
    );
    // Group / CC (more than one counterparty) and rumors not addressed to us are
    // unsupported — drop the whole rumor, storing no row.
    if (conversationKey === null) return null;
    const subject = getSubject(rumor.tags) ?? null;
    const replyToId = getReplyToId(rumor.tags) ?? null;
    const orderAt = messageOrderAt(rumor);

    const absolute = messageExpiryFields(rumor);
    if (isExpiredMessage(rumor)) return false;
    const isLegacyPeerText = conversationKey !== accountPubkey && rumor.content.trim().length > 0;
    const disappearAfterSeconds =
      absolute.disappearAfterSeconds ??
      (isLegacyPeerText ? disappearingMessageDuration(rumor) : null);
    const expiresAt =
      absolute.expiresAt ??
      (disappearAfterSeconds !== null && rumor.pubkey === accountPubkey
        ? orderAt + disappearAfterSeconds * 1000
        : null);

    const stored = await profileAsync(profile, 'db.storeTransaction', () =>
      db.transaction(async (tx) => {
        if (this.independentReceiver && !(await canReceiveForAccount(accountPubkey, tx)))
          return false;
        if (options.isCurrent?.() === false) return false;
        if (absolute.expiresAt !== null && absolute.expiresAt <= Date.now()) return false;
        const conversation = await profileAsync(profile, 'db.selectConversation', () =>
          tx
            .select()
            .from(conversations)
            .where(
              and(
                eq(conversations.accountPubkey, accountPubkey),
                eq(conversations.conversationKey, conversationKey),
              ),
            )
            .get(),
        );
        if (options.isCurrent?.() === false) return false;
        if (isClearedConversationMessage(conversation, rumor.id, orderAt)) {
          if (options.enqueueRelay)
            throw new Error('Conversation was deleted before the send completed');
          return false;
        }
        const pendingDeletion = await resolvePendingMessageDeletions(
          tx,
          accountPubkey,
          rumor,
          false,
          disappearAfterSeconds !== null,
        );
        const expired = expiresAt !== null && expiresAt <= Date.now();
        const deleted = pendingDeletion !== null || expired;
        const scrub = deleted && disappearAfterSeconds !== null;
        const inserted = await profileAsync(profile, 'db.insertMessage', () =>
          tx
            .insert(messages)
            .values({
              accountPubkey,
              id: rumor.id!,
              deleted,
              conversationKey,
              senderPubkey: rumor.pubkey,
              kind: rumor.kind,
              content: scrub ? '' : rumor.content,
              disappearAfterSeconds,
              expiresAt,
              createdAt: rumor.created_at,
              orderAt,
              replyToId: scrub ? null : replyToId,
              subject: scrub ? null : subject,
              tags: scrub ? [] : rumor.tags,
              rumor: scrub ? scrubbedRumor(rumor) : rumor,
              deliveryStatus:
                !scrub &&
                options.enqueueRelay &&
                (rumor.kind === KIND_CHAT || rumor.kind === KIND_FILE)
                  ? 'queued'
                  : null,
              sourceRelays:
                sourceRelays && sourceRelays.length > 0 ? normalizeRelayUrls(sourceRelays) : null,
            })
            .onConflictDoNothing()
            .returning({ id: messages.id })
            .all(),
        );
        if (inserted.length === 0) return false;

        const ownEvent =
          pendingDeletion?.ownDeletion ??
          (!deleted && rumor.kind === KIND_REACTION && rumor.pubkey === accountPubkey
            ? rumor
            : null);
        if (ownEvent) {
          if (!conversation) {
            // History can deliver a reaction and its retraction before the first
            // chat. Keep the cursor and target addressable without opening a request.
            await tx.insert(conversations).values({
              accountPubkey,
              conversationKey,
              deleted: true,
              createdAt: rumor.created_at,
              createdOrderAt: orderAt,
              updatedAt: rumor.created_at,
              updatedOrderAt: orderAt,
            });
          }
          await advanceReadForOwnEvent(tx, accountPubkey, conversationKey, ownEvent);
        }

        if (scrub) {
          if (pendingDeletion && !pendingDeletion.selfAddressed) {
            await this.recordMessageDeletion(
              tx,
              accountPubkey,
              privateArchiveDeletionRumor(
                accountPubkey,
                rumor.id,
                rumor.kind,
                pendingDeletion.ownDeletion,
              ),
              false,
            );
          }
          return 'hidden';
        }
        if (options?.enqueueRelay) {
          await tx.insert(relayOutboxJobs).values({
            accountPubkey,
            messageId: rumor.id!,
            scope: 'all_recipient_relays',
            createdAt: Math.floor(Date.now() / 1000),
          });
        }

        // Our reactions advance reads only. Peer reactions have a separate preview cursor.
        if (rumor.kind === KIND_REACTION) {
          const arrival = options.intake === 'live' || options.intake === 'recovery';
          if (!deleted && rumor.pubkey !== accountPubkey && (arrival || options.recoveryPreview)) {
            await recordReactionPreview(
              tx,
              { accountPubkey, conversationKey },
              rumor,
              orderAt,
              () => this.currentReactionPresence(),
              { notify: arrival },
            );
          }
          return deleted ? 'hidden' : true;
        }

        // Index every media URL at the persistence choke point. Kind-15 has one
        // encrypted attachment; kind-14 may contain several direct media URLs.
        if (rumor.kind === 15) {
          await profileAsync(profile, 'db.recordAttachmentMedia', () =>
            recordAttachmentMedia(tx, rumor, accountPubkey, conversationKey),
          );
        } else if (rumor.kind === 14 && disappearAfterSeconds === null) {
          await profileAsync(profile, 'db.recordEmbeddedMedia', () =>
            recordEmbeddedMedia(tx, rumor, accountPubkey, conversationKey),
          );
        }

        const isOutgoing = rumor.pubkey === accountPubkey;
        const isVisibleMessage = !deleted;
        const isActive = this.isConversationActive(accountPubkey, conversationKey);
        // Advance the read cursor to this message when we've evidently seen up to
        // it: our own send (incl. one synced from another device — we replied
        // there), or any message arriving while we're viewing the conversation.
        const advanceRead = (isOutgoing || isActive) && isVisibleMessage;
        // A message that adds to the unread badge: from the peer, not a reaction,
        // and not while we're viewing the conversation. Independent of arrival
        // order — see the out-of-order branch below.
        const bumpUnread = !isOutgoing && !isActive && isVisibleMessage;

        if (deleted && (conversation || ownEvent)) return 'hidden';

        // The inbox-vs-request gate is per-conversation (`hasReplied`): a stranger's
        // first message lands in Requests until we reply, and deleting a chat resets
        // that so a later message becomes a fresh request again. Explicit contacts
        // are the only bypass — someone the user deliberately saved is trusted and
        // routes straight to the main inbox, even after a delete. (Contacts are
        // never auto-added; only an explicit "add" puts someone here.) Checked only
        // for incoming 1:1 messages, and only when we'd otherwise leave it unreplied.
        const needsContactCheck = !isOutgoing && conversation?.hasReplied !== true;
        const senderIsContact =
          needsContactCheck &&
          (
            await profileAsync(profile, 'db.selectContact', () =>
              tx
                .select({ pubkey: contacts.pubkey })
                .from(contacts)
                .where(
                  and(eq(contacts.accountPubkey, accountPubkey), eq(contacts.pubkey, rumor.pubkey)),
                )
                .limit(1)
                .all(),
            )
          ).length > 0;
        const repliedNow = isOutgoing || senderIsContact;
        let afterForNotification: NotificationConversationState | null = null;

        if (!conversation) {
          const read = advanceRead ? { orderAt, id: rumor.id } : null;
          const unreadCount = bumpUnread ? 1 : 0;
          await profileAsync(profile, 'db.insertConversation', () =>
            tx
              .insert(conversations)
              .values({
                accountPubkey,
                conversationKey,
                name: subject,
                createdAt: rumor.created_at,
                createdOrderAt: orderAt,
                updatedAt: rumor.created_at,
                updatedOrderAt: orderAt,
                lastMessageAt: isVisibleMessage ? rumor.created_at : null,
                lastMessageOrderAt: isVisibleMessage ? orderAt : null,
                lastMessageId: isVisibleMessage ? rumor.id! : null,
                unreadCount,
                lastReadAt: read ? Math.floor(read.orderAt / 1000) : null,
                lastReadOrderAt: read?.orderAt ?? null,
                lastReadMessageId: read?.id ?? null,
                hasReplied: repliedNow,
              })
              .run(),
          );
          afterForNotification = {
            deleted: false,
            hasReplied: repliedNow,
            muted: false,
            unreadCount,
            lastMessageId: isVisibleMessage ? rumor.id! : null,
          };
        } else {
          const conv = conversation;
          // Only the newest message moves the "last message" pointer and
          // resurrects a soft-deleted row; an out-of-order older one still counts
          // toward unread (tying that to "is newest" was the under-count bug).
          const isNewest =
            !conv.lastMessageId ||
            conv.lastMessageOrderAt == null ||
            isMessageOrderNewer(
              { orderAt, id: rumor.id! },
              { orderAt: conv.lastMessageOrderAt, id: conv.lastMessageId },
            );
          // Advance the read cursor **forward only**. A self/active message that
          // arrives out of order — older than the cursor, which is the norm during
          // history backfill (it pages newest→oldest) — must not drag the cursor
          // backwards and re-mark newer messages (including our own later replies)
          // unread. `maxCursor` keeps it monotonic.
          const prevCursor: ReadCursor | null =
            conv.lastReadOrderAt != null
              ? { orderAt: conv.lastReadOrderAt, id: conv.lastReadMessageId ?? '' }
              : null;
          const nextCursor = advanceRead
            ? maxCursor({ orderAt, id: rumor.id! }, prevCursor)
            : prevCursor;
          const newCursorOrderAt = nextCursor?.orderAt ?? null;
          const newCursorId = nextCursor?.id || null;
          // Recompute the unread tally against the (possibly advanced) cursor —
          // single source of truth for both the list badge and the in-chat count.
          // Skip only when already maxed and this message can't lower it (doesn't
          // advance the cursor): it stays 99+, no scan needed.
          const unread =
            !advanceRead && conv.unreadCount >= UNREAD_CAP
              ? conv.unreadCount
              : await countUnreadCapped(
                  tx,
                  accountPubkey,
                  conversationKey,
                  newCursorOrderAt != null
                    ? { orderAt: newCursorOrderAt, id: newCursorId ?? '' }
                    : null,
                  profile,
                );
          await profileAsync(profile, 'db.updateConversation', () =>
            tx
              .update(conversations)
              .set({
                lastMessageAt: isNewest ? rumor.created_at : conv.lastMessageAt,
                lastMessageOrderAt: isNewest ? orderAt : conv.lastMessageOrderAt,
                lastMessageId: isNewest ? rumor.id! : conv.lastMessageId,
                ...(isNewest ? { updatedAt: rumor.created_at, updatedOrderAt: orderAt } : {}),
                unreadCount: unread,
                lastReadAt: nextCursor?.orderAt === orderAt ? rumor.created_at : conv.lastReadAt,
                lastReadOrderAt: newCursorOrderAt,
                lastReadMessageId: newCursorId,
                hasReplied: repliedNow ? true : conv.hasReplied,
                name: subject && !conv.name ? subject : conv.name,
                deleted: isNewest ? false : conv.deleted,
              })
              .where(
                and(
                  eq(conversations.accountPubkey, accountPubkey),
                  eq(conversations.conversationKey, conversationKey),
                ),
              )
              .run(),
          );
          afterForNotification = {
            deleted: isNewest ? false : conv.deleted,
            hasReplied: repliedNow || conv.hasReplied,
            muted: conv.muted,
            unreadCount: unread,
            lastMessageId: isNewest ? rumor.id! : conv.lastMessageId,
          };
        }
        if (afterForNotification && !deleted) {
          await recordNotificationEvent(tx, {
            accountPubkey,
            conversationKey,
            rumor,
            before: conversation ?? null,
            after: afterForNotification,
            eligible: options.intake === 'live' || options.intake === 'recovery',
            incoming: !isOutgoing,
            userPresent: this.receivePresence ?? !platform.notifications.shouldNotifyNow(),
          });
        }
        return deleted ? 'hidden' : true;
      }),
    );
    if (stored === true) {
      // The write already holds every column — merge into the warm tail instead
      // of invalidating it and queueing a full window re-read.
      mergeStoredMessageIntoTail(accountPubkey, {
        deleted: false,
        accountPubkey,
        id: rumor.id!,
        conversationKey,
        senderPubkey: rumor.pubkey,
        kind: rumor.kind,
        content: rumor.content,
        disappearAfterSeconds,
        expiresAt,
        createdAt: rumor.created_at,
        orderAt,
        replyToId,
        subject,
        tags: rumor.tags,
        rumor,
        deliveryStatus:
          options?.enqueueRelay && (rumor.kind === KIND_CHAT || rumor.kind === KIND_FILE)
            ? 'queued'
            : null,
        deliveryError: null,
        sourceRelays:
          sourceRelays && sourceRelays.length > 0 ? normalizeRelayUrls(sourceRelays) : null,
      });
    }
    return stored;
  }
}

export const dmService = new DmService();

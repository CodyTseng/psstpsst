import { isExpiredMessage, messageExpiration } from '@/lib/nostr/disappearing-message';
import type { Rumor } from '@/db/schema/types';
import i18n from '@/i18n';
import { scheduleBackgroundDeadline } from '@/lib/background-deadline';
import { IS_DEVELOPMENT_BUILD } from '@/lib/environment';
import { platform } from '@/platform';
import { getActiveAccountPubkey } from '@/services/account/account.service';
import {
  getMainInboxUnreadCount,
  unreadCountService,
} from '@/services/conversation/unread-count.service';
import { invalidateAllWarmedMessageTails } from '@/services/conversation/message-tail-cache';
import { observedPeerKeyService } from '@/services/dm/observed-peer-key.service';
import { KIND_REACTION } from '@/services/crypto/nip17-gift-wrap';
import { dmService } from '@/services/dm/dm.service';
import { receiveSessionStore } from '@/services/dm/receive-session';
import { retryUnreadIndicator } from '@/services/unread-indicator.service';
import { isMessageOrderNewer, messageOrderAt } from '@/lib/nostr/message-order';

import { registerBackgroundPoll, unregisterBackgroundPoll } from './background-task';
import type { NotificationCandidate, NotificationConversation } from './notification-filter';
import { evaluateNotificationRumors, buildNotificationContent } from './notification-policy';
import {
  discardNotificationEvents,
  getLiveNotificationReactionIds,
} from './notification-events.service';
import { pushRegistrationService } from './push-registration.service';
import {
  DEFAULT_NOTIFICATION_CONTENT_PREFERENCES,
  getBatteryOptimizationPrompted,
  getDndWindow,
  getNotificationContentPreferences,
  getNotificationsEnabled,
  getQuietMessageRequests,
  getUnreadIndicatorsEnabled,
  isDndActiveNow,
  setBatteryOptimizationPrompted,
  setDndWindow,
  setNotificationContentPreferences,
  setNotificationsEnabled,
  type DndWindow,
  type NotificationContentPreferences,
} from './notification-prefs';

/** One fixed window coalesces a burst without indefinitely delaying a busy stream. */
export const NOTIFICATION_AGGREGATION_WINDOW_MS = 1_000;

export type NotificationStatus = {
  /** The notification preference the user toggled in Settings. */
  enabled: boolean;
  /** Whether the OS has granted notification permission. */
  granted: boolean;
};

type ScheduledFlush = {
  cancelTimer(): void;
  flushing: boolean;
  promise: Promise<void>;
  resolve(): void;
  reject(error: unknown): void;
};

type NotifyOptions = {
  /** Cold polls do not establish a live DM session. */
  accountPubkey?: string;
  deliveryKind?: NotificationConversation['deliveryKind'];
  /** A bounded background-task batch is already complete; deliver it without
   * waiting on an RN timer that may not receive Choreographer frames. */
  flushImmediately?: boolean;
};

/**
 * Local-notification manager. Multiple messages coalesce into one notification.
 * Sender identity and message content are independently opt-in and default off;
 * the generic count remains the fallback presentation.
 *
 * Every newly-stored rumor flows through ONE funnel (`notifyNewRumors`),
 * regardless of producer:
 *
 * - **Live path:** the `onNewMessage` hook — the decrypt-and-store path only,
 *   never the backup importer — fires while the app is backgrounded but the JS
 *   runtime is still alive.
 * - **Background poll:** `background-task.ts` wakes periodically (WorkManager on
 *   Android, main-process timer on desktop; disabled on iOS), runs `dmService.pollForNotifications`,
 *   and hands the freshly-stored rumors here.
 *
 * The funnel claims durable notification events, so app, extension, live
 * listener and poll share at-most-once ownership. The platform port decides
 * whether now is a good time to notify (`shouldNotifyNow`):
 * mobile gates on the app being strictly backgrounded, desktop on the window
 * being hidden or unfocused.
 *
 * All OS interaction goes through the `notifications` platform port, which
 * tolerates the capability being absent (Expo Go / pre-rebuild dev client).
 */
class NotificationService {
  private initialized = false;
  private enabled = false;
  private contentPreferences = DEFAULT_NOTIFICATION_CONTENT_PREFERENCES;
  private contentPreferencesLoaded = false;
  private contentPreferencesLoading: Promise<void> | null = null;
  private dndWindow: DndWindow | null = null;
  private dndLoading: Promise<DndWindow> | null = null;
  private cachedStatus: NotificationStatus | null = null;
  private statusRevision = 0;
  private settingsWrites = new Set<Promise<void>>();
  /** Whether the native handler/channel/tap-listener have been wired. Done lazily
   * once notification permission is granted (no error if the module is absent). */
  private nativeWired = false;
  /** Serializes native foreground-service start/stop transitions independently
   * from notification aggregation. */
  private backgroundMessagingQueue: Promise<void> = Promise.resolve();
  /** Qualifying messages seen since the user last returned to the app. */
  private pendingAccountPubkey: string | null = null;
  private pendingCount = 0;
  private pendingRequestCount = 0;
  private pendingTracked = new Map<string, NotificationCandidate>();
  private latestPendingAccepted: NotificationCandidate | null = null;
  /** Only the newest ordinary messages are needed to render their aggregate. */
  private latestPending: NotificationCandidate | null = null;
  /** A fixed-window flush timer. New messages join the existing window rather
   * than resetting it, so a continuous stream can never postpone delivery. */
  private scheduledFlush: ScheduledFlush | null = null;
  /** Serializes count updates, dismiss/present, and the user-returned reset so
   * near-simultaneous messages can't interleave or race the reset. */
  private queue: Promise<void> = Promise.resolve();
  private notificationEpoch = 0;

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    platform.database?.addChangeListener((event) => {
      if (!event.external) return;
      if (
        (!event.tableName || event.tableName === 'notification_events') &&
        platform.notifications.shouldNotifyNow()
      ) {
        void this.notifyNewRumors([]).catch((error) =>
          console.warn('[notifications] Unable to deliver committed events.', error),
        );
      }
      if (!event.tableName || event.tableName === 'device_preferences') {
        this.contentPreferencesLoaded = false;
        this.dndWindow = null;
      }
      invalidateAllWarmedMessageTails();
      observedPeerKeyService.invalidateCache();
    });
    receiveSessionStore.subscribe((next, previous) => {
      if (next.status === previous.status && next.accountPubkey === previous.accountPubkey) return;
      if (next.status !== 'ready') this.clearPendingState();
      void this.syncBackgroundMessaging().catch((error) => {
        console.warn('[notifications] Failed to update background receiving.', error);
      });
    });

    // Warm settings independently so a failed optional read cannot stop notification delivery.
    void this.getDndWindow().catch((error) =>
      console.warn('[notifications] Unable to warm quiet-hours settings.', error),
    );
    const [enabled] = await Promise.all([getNotificationsEnabled(), this.getContentPreferences()]);
    this.enabled = enabled;
    pushRegistrationService.setEnabled(enabled);
    platform.notifications.addUserReturnedListener(() => {
      this.resetPending();
      const returnedAt = Date.now();
      const account = dmService.getAccountPubkey();
      if (account)
        void discardNotificationEvents(account, 'system', returnedAt).catch((error) => {
          console.warn('[notifications] Unable to discard background events on return.', error);
        });
      void pushRegistrationService.reconcile();
    });
    platform.pushNotifications?.addTokenChangedListener(() => {
      void pushRegistrationService.reconcile();
    });
    if (platform.pushNotifications?.isAvailable()) {
      platform.networkState.addStateListener((state) => {
        if (state.isConnected === true) void pushRegistrationService.reconcile();
      });
      receiveSessionStore.subscribe(() => {
        void pushRegistrationService.reconcile();
      });
    }

    // Always listen for live messages (cheap; the funnel guards on `enabled`).
    dmService.addListener({
      onNewMessage: (rumor) => {
        void this.notifyNewRumors([rumor]).catch((error) => {
          console.warn('[notifications] Failed to process a live message.', error);
        });
      },
    });
    if (this.enabled) {
      if (!platform.notifications.isAvailable()) {
        this.cachedStatus = { enabled: false, granted: false };
        await this.syncBackgroundMessaging();
        return;
      }
      const granted = await platform.notifications.ensurePermission(
        i18n.t('notifications.channel_name'),
      );
      this.cachedStatus = { enabled: this.enabled, granted };
      if (!granted) {
        await this.handlePermissionLoss();
        return;
      }
      await this.requestBatteryOptimizationExemptionOnce();
      this.wireNative();
      await retryUnreadIndicator();
    }
    await this.syncBackgroundMessaging();
    void pushRegistrationService.reconcile();
  }

  /** Native residency and periodic recovery share the receive-readiness gate.
   * A login pointer or notification preference alone cannot resume a stale key. */
  private syncBackgroundMessaging(): Promise<void> {
    const canRun = () =>
      this.enabled && this.nativeWired && receiveSessionStore.getState().status === 'ready';
    const stop = () =>
      Promise.all([platform.backgroundMessaging.stop(), unregisterBackgroundPoll()]);
    const run = this.backgroundMessagingQueue.then(async () => {
      if (!canRun()) {
        await stop();
        return;
      }
      await registerBackgroundPoll();
      // Key invalidation can arrive while the OS registers the periodic task.
      if (!canRun()) {
        await stop();
        return;
      }
      if (platform.backgroundMessaging.isAvailable()) {
        await platform.backgroundMessaging.start({
          channelName: i18n.t('notifications.channel_name'),
          message: i18n.t('notifications.background_service_message'),
        });
      }
    });
    this.backgroundMessagingQueue = run.catch(() => {});
    return run;
  }

  /** Android's relay transport cannot use FCM, so Doze can break timely message
   * delivery. Ask once, only after notification permission is available; a
   * denial stays respected and the Notifications screen retains manual guidance. */
  private async requestBatteryOptimizationExemptionOnce(): Promise<void> {
    if (!platform.backgroundMessaging.isAvailable()) return;
    try {
      if (await getBatteryOptimizationPrompted()) return;
      if (await platform.backgroundMessaging.isBatteryOptimizationExempt()) {
        await setBatteryOptimizationPrompted();
        return;
      }
      const opened = await platform.backgroundMessaging.requestBatteryOptimizationExemption();
      if (opened) await setBatteryOptimizationPrompted();
    } catch (error) {
      // This optional reliability prompt must never prevent notification setup.
      console.warn('[notifications] Unable to request a battery-optimization exemption.', error);
    }
  }

  /** Set up the notification handler and tap behavior — once,
   * and only when notifications are on. */
  private wireNative(): void {
    if (this.nativeWired) return;
    if (!platform.notifications.isAvailable()) return;
    this.nativeWired = true;
    platform.notifications.setDefaultHandler();
    // No tap handler: tapping just opens the app (cold → the chats list, warm →
    // wherever it was), and the user's return already dismisses the standing
    // notification. Navigating from here risks touching the router before it's
    // mounted on a cold launch from a tap.
  }

  /**
   * The single counting funnel. Feed it freshly-stored rumors — from the live
   * `onNewMessage` hook, external database invalidation or background poll —
   * and it claims eligible durable events, then adds them
   * to one short aggregation window. Called on a cold background-task launch
   * too, where `init` never ran: the preference is then read from storage
   * instead of the in-memory flag.
   */
  async notifyNewRumors(rumors: Rumor[], options: NotifyOptions = {}): Promise<void> {
    const epoch = this.notificationEpoch;
    if (!(await this.isEnabled())) return;
    // Quiet hours: messages arriving inside the window are stored and counted
    // as unread, but never notify — nothing is queued for later delivery.
    if (await isDndActiveNow()) return;
    if (!platform.notifications.shouldNotifyNow()) return;

    const accountPubkey = options.accountPubkey ?? dmService.getAccountPubkey();
    if (!accountPubkey) return;
    if (options.accountPubkey && options.accountPubkey !== (await getActiveAccountPubkey())) return;
    const canReceive = () =>
      options.deliveryKind === 'proximity' || !this.isRelayReceiveBlocked(accountPubkey);
    if (!canReceive()) return;

    let flushPromise: Promise<void> | null = null;
    await this.enqueue(async () => {
      if (epoch !== this.notificationEpoch) return;
      const qualifying = await evaluateNotificationRumors(
        rumors,
        accountPubkey,
        !platform.notifications.shouldNotifyNow(),
        options.deliveryKind,
      );
      if (epoch !== this.notificationEpoch || !canReceive()) return;
      if (qualifying.length === 0) return;

      // Settings or presence can change while filtering waits on SQLite.
      if (
        epoch !== this.notificationEpoch ||
        !this.enabled ||
        !platform.notifications.shouldNotifyNow()
      )
        return;

      if (this.pendingAccountPubkey !== accountPubkey) {
        this.resetAggregate();
        this.pendingAccountPubkey = accountPubkey;
      }
      for (const candidate of qualifying) {
        const rumor = candidate.rumor;
        if (
          rumor.kind === KIND_REACTION ||
          messageExpiration(rumor, candidate.conversation.deliveryKind) !== null
        ) {
          this.pendingTracked.set(rumor.id, candidate);
          continue;
        }
        this.pendingCount += 1;
        if (candidate.kind === 'request') this.pendingRequestCount += 1;
        else if (
          !this.latestPendingAccepted ||
          this.isNewer(rumor, this.latestPendingAccepted.rumor)
        ) {
          this.latestPendingAccepted = candidate;
        }
        if (!this.latestPending || this.isNewer(rumor, this.latestPending.rumor)) {
          this.latestPending = candidate;
        }
      }
      flushPromise = this.scheduleFlush();
    });
    if (options.flushImmediately) {
      const scheduled = this.scheduledFlush;
      if (scheduled && !scheduled.flushing) {
        scheduled.cancelTimer();
        this.runScheduledFlush(scheduled);
      }
    }
    // Background-task callers await this method, keeping their execution window
    // alive until the aggregate reaches the OS. Live listeners intentionally
    // fire-and-forget the same promise.
    if (flushPromise) await flushPromise;
  }

  private async isEnabled(): Promise<boolean> {
    // A cold background-task launch never runs `init`; read the preference
    // from storage so the poll path works headless too.
    if (!this.initialized) this.enabled = await getNotificationsEnabled();
    return this.enabled;
  }

  private isRelayReceiveBlocked(accountPubkey: string | null): boolean {
    const session = receiveSessionStore.getState();
    return (
      (session.status === 'key-required' && session.accountPubkey === accountPubkey) ||
      (session.status === 'ready' && session.accountPubkey !== accountPubkey)
    );
  }

  private isNewer(candidate: Rumor, current: Rumor): boolean {
    const candidateOrder = messageOrderAt(candidate);
    const currentOrder = messageOrderAt(current);
    return isMessageOrderNewer(
      { orderAt: candidateOrder, id: candidate.id },
      { orderAt: currentOrder, id: current.id },
    );
  }

  private async ensureContentPreferencesLoaded(): Promise<void> {
    if (this.contentPreferencesLoaded) return;
    if (!this.contentPreferencesLoading) {
      this.contentPreferencesLoading = getNotificationContentPreferences()
        .then((preferences) => {
          if (!this.contentPreferencesLoaded) {
            this.contentPreferences = preferences;
            this.contentPreferencesLoaded = true;
          }
        })
        .finally(() => {
          this.contentPreferencesLoading = null;
        });
    }
    await this.contentPreferencesLoading;
  }

  /** Serialize a critical section after the current one; the queue itself
   * never dies (a failed section doesn't poison later ones). */
  private enqueue(section: () => Promise<void>): Promise<void> {
    const run = this.queue.then(section);
    this.queue = run.catch(() => {});
    return run;
  }

  /** The user is looking at the app again: clear the running tally (and the
   * pending batch with it) and dismiss the standing notification. Queued so it
   * can't interleave with an in-flight present. */
  private resetPending(): void {
    this.clearPendingState();
    void this.enqueue(async () => {
      this.clearPendingState();
      await platform.notifications.dismissAll();
    }).catch(() => {
      // Clearing a stale notification is best-effort.
    });
  }

  /** Start one bounded aggregation window from the first qualifying message. */
  private scheduleFlush(): Promise<void> {
    if (this.scheduledFlush) return this.scheduledFlush.promise;

    let resolve!: () => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<void>((resolvePromise, rejectPromise) => {
      resolve = resolvePromise;
      reject = rejectPromise;
    });
    const scheduled: ScheduledFlush = {
      cancelTimer: scheduleBackgroundDeadline(() => {
        this.runScheduledFlush(scheduled);
      }, NOTIFICATION_AGGREGATION_WINDOW_MS),
      flushing: false,
      promise,
      resolve,
      reject,
    };
    this.scheduledFlush = scheduled;
    return promise;
  }

  /** Complete a timer-backed aggregate from either RN's timer or a native pulse. */
  private runScheduledFlush(scheduled: ScheduledFlush): void {
    if (scheduled.flushing) return;
    scheduled.flushing = true;
    void this.enqueue(async () => {
      try {
        await this.flushAggregate();
      } finally {
        // Clear inside the serialized section: work that joined the window
        // before this flush is included; later work opens a new one.
        if (this.scheduledFlush === scheduled) this.scheduledFlush = null;
      }
    }).then(scheduled.resolve, scheduled.reject);
  }

  /** Post one privacy-configured notification for everything in the window. */
  private async flushAggregate(): Promise<void> {
    const epoch = this.notificationEpoch;
    if (this.pendingCount === 0 && this.pendingTracked.size === 0) return;
    if (!platform.notifications.isAvailable()) return;
    // The user may return during the aggregation window.
    if (!platform.notifications.shouldNotifyNow()) return;
    // Quiet hours may have started during the aggregation window: drop the
    // pending aggregate so it is not delivered after the window ends.
    if (await isDndActiveNow()) {
      this.resetAggregate();
      return;
    }
    // The user may have revoked the OS grant since enabling the preference —
    // re-check at the actual delivery boundary.
    if (!(await platform.notifications.hasPermission())) {
      await this.handlePermissionLoss();
      return;
    }

    // A request preference change during the window leaves accepted alerts intact.
    const hasRequests =
      this.pendingRequestCount > 0 ||
      [...this.pendingTracked.values()].some((candidate) => candidate.kind === 'request');
    const quietRequests = hasRequests && (await getQuietMessageRequests());
    if (quietRequests) {
      this.pendingCount -= this.pendingRequestCount;
      this.pendingRequestCount = 0;
      this.latestPending = this.latestPendingAccepted;
    }
    await this.ensureContentPreferencesLoaded();
    const accountPubkey = await getActiveAccountPubkey();
    if (!accountPubkey || accountPubkey !== this.pendingAccountPubkey) {
      this.resetAggregate();
      return;
    }

    if (quietRequests) {
      for (const [id, candidate] of this.pendingTracked) {
        if (candidate.kind === 'request') this.pendingTracked.delete(id);
      }
    }
    await this.pruneUnavailableMessages(accountPubkey);
    if (this.pendingCount === 0 && this.pendingTracked.size === 0) return;

    const badgeCount = (await getUnreadIndicatorsEnabled())
      ? await getMainInboxUnreadCount(accountPubkey)
      : 0;
    let dismissed = false;
    for (;;) {
      let latestPending = this.latestPending;
      for (const candidate of this.pendingTracked.values()) {
        if (!latestPending || this.isNewer(candidate.rumor, latestPending.rumor))
          latestPending = candidate;
      }
      const count = this.pendingCount + this.pendingTracked.size;
      if (!latestPending || count === 0) return;
      const content = await buildNotificationContent(latestPending.rumor, count, accountPubkey, {
        conversation: latestPending.conversation,
        preferences: this.contentPreferences,
        hasReactions: [...this.pendingTracked.values()].some(
          (candidate) => candidate.rumor.kind === KIND_REACTION,
        ),
      });
      if (!dismissed) {
        // Replace the single notification surface owned by this app.
        await platform.notifications.dismissAll();
        dismissed = true;
      }
      const currentAccountPubkey = await getActiveAccountPubkey();
      // A deletion or expiry during preview I/O can change the count and
      // the latest valid candidate. Each retry removes at least one entry.
      if (await this.pruneUnavailableMessages(accountPubkey)) continue;
      if (
        epoch !== this.notificationEpoch ||
        (latestPending.conversation.deliveryKind === 'relay' &&
          this.isRelayReceiveBlocked(accountPubkey)) ||
        !platform.notifications.shouldNotifyNow() ||
        accountPubkey !== currentAccountPubkey
      )
        return;
      if (IS_DEVELOPMENT_BUILD && process.env.NODE_ENV !== 'test') {
        console.info(`[notifications] Presenting aggregate; count = ${count}`);
      }
      const presented = await platform.notifications.present({ ...content, badgeCount });
      // Presentation can fail transiently on desktop. Disable only if the grant is gone.
      if (!presented && !(await platform.notifications.hasPermission()))
        await this.handlePermissionLoss();
      return;
    }
  }

  private async pruneUnavailableMessages(accountPubkey: string): Promise<boolean> {
    if (this.pendingTracked.size === 0) return false;
    const reactionIds = [...this.pendingTracked.values()]
      .filter((candidate) => candidate.rumor.kind === KIND_REACTION)
      .map((candidate) => candidate.rumor.id);
    const live = reactionIds.length
      ? await getLiveNotificationReactionIds(accountPubkey, reactionIds)
      : null;
    let removed = false;
    for (const [id, candidate] of this.pendingTracked) {
      if (
        isExpiredMessage(candidate.rumor, candidate.conversation.deliveryKind) ||
        (candidate.rumor.kind === KIND_REACTION && !live?.has(id))
      ) {
        this.pendingTracked.delete(id);
        removed = true;
      }
    }
    return removed;
  }

  private clearPendingState(): void {
    this.notificationEpoch++;
    if (this.scheduledFlush && !this.scheduledFlush.flushing) {
      this.scheduledFlush.cancelTimer();
      this.scheduledFlush.resolve();
      this.scheduledFlush = null;
    }
    this.resetAggregate();
  }

  private resetAggregate(): void {
    this.pendingAccountPubkey = null;
    this.pendingCount = 0;
    this.pendingRequestCount = 0;
    this.pendingTracked.clear();
    this.latestPendingAccepted = null;
    this.latestPending = null;
  }

  private async handlePermissionLoss(): Promise<void> {
    this.statusRevision += 1;
    this.cachedStatus = { enabled: false, granted: false };
    this.enabled = false;
    pushRegistrationService.setEnabled(false);
    this.clearPendingState();
    await setNotificationsEnabled(false);
    const account = dmService.getAccountPubkey() ?? (await getActiveAccountPubkey());
    if (account) await discardNotificationEvents(account, 'system');
    await this.syncBackgroundMessaging();
    await platform.notifications.dismissAll();
    void pushRegistrationService.reconcile();
  }

  // ---- Settings surface ----

  /** Synchronous snapshots read only settled in-memory data, never storage or OS APIs. */
  getCachedStatus(): NotificationStatus | null {
    return this.cachedStatus;
  }
  getCachedContentPreferences(): NotificationContentPreferences | null {
    return this.contentPreferencesLoaded ? this.contentPreferences : null;
  }
  getCachedDndWindow(): DndWindow | null {
    return this.dndWindow;
  }

  /** Prepare the small device settings before navigation without requesting OS permission. */
  async prepareSettings(): Promise<void> {
    await Promise.allSettled([...this.settingsWrites]);
    await Promise.all([
      this.getContentPreferences(),
      this.getDndWindow(),
      unreadCountService.getIndicatorsEnabled(),
    ]);
    if (this.cachedStatus == null) await this.getStatus();
  }

  async getStatus(): Promise<NotificationStatus> {
    const revision = this.statusRevision;
    const available = platform.notifications.isAvailable();
    const granted = available && (await platform.notifications.hasPermission());
    const status = { enabled: available && this.enabled, granted };
    if (revision === this.statusRevision) this.cachedStatus = status;
    return status;
  }

  async getContentPreferences(): Promise<NotificationContentPreferences> {
    await this.ensureContentPreferencesLoaded();
    return this.contentPreferences;
  }

  async setContentPreferences(preferences: NotificationContentPreferences): Promise<void> {
    await this.trackSettingsWrite(
      setNotificationContentPreferences(preferences).then(() => {
        this.contentPreferences = preferences;
        this.contentPreferencesLoaded = true;
      }),
    );
  }

  async getDndWindow(): Promise<DndWindow> {
    if (this.dndWindow) return this.dndWindow;
    if (!this.dndLoading) {
      this.dndLoading = getDndWindow()
        .then((window) => {
          this.dndWindow ??= window;
          return this.dndWindow;
        })
        .finally(() => {
          this.dndLoading = null;
        });
    }
    return this.dndLoading;
  }

  async setDndWindow(window: DndWindow): Promise<void> {
    await this.trackSettingsWrite(
      setDndWindow(window).then(() => {
        this.dndWindow = window;
      }),
    );
  }

  private async trackSettingsWrite(write: Promise<void>): Promise<void> {
    this.settingsWrites.add(write);
    try {
      await write;
    } finally {
      this.settingsWrites.delete(write);
    }
  }

  /** Turn notifications on: request OS permission, persist the preference, schedule
   * the background poll. Returns the resulting status so the UI can surface a
   * denied (or unavailable) state. */
  async enable(): Promise<NotificationStatus> {
    this.statusRevision += 1;
    if (!platform.notifications.isAvailable()) {
      this.cachedStatus = { enabled: false, granted: false };
      return this.cachedStatus;
    }
    const granted = await platform.notifications.ensurePermission(
      i18n.t('notifications.channel_name'),
    );
    if (!granted) {
      await this.handlePermissionLoss();
      return { enabled: false, granted: false };
    }
    await this.requestBatteryOptimizationExemptionOnce();
    this.enabled = true;
    await setNotificationsEnabled(true);
    pushRegistrationService.setEnabled(true);
    this.wireNative(); // set up handler/channel/tap listener now, no restart needed
    await retryUnreadIndicator();
    await this.syncBackgroundMessaging();
    void pushRegistrationService.reconcile();
    this.cachedStatus = { enabled: true, granted: true };
    return this.cachedStatus;
  }

  async disable(): Promise<void> {
    this.statusRevision += 1;
    this.cachedStatus = { enabled: false, granted: this.cachedStatus?.granted ?? false };
    this.enabled = false;
    pushRegistrationService.setEnabled(false);
    await setNotificationsEnabled(false);
    const account = dmService.getAccountPubkey() ?? (await getActiveAccountPubkey());
    if (account) await discardNotificationEvents(account, 'system');
    this.clearPendingState();
    await this.enqueue(async () => {
      this.clearPendingState();
      await this.syncBackgroundMessaging();
      await platform.notifications.dismissAll();
    });
    void pushRegistrationService.reconcile();
  }
}

export const notificationService = new NotificationService();

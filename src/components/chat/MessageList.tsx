import { useDateTimePreferences } from '@/stores/date-time.store';
import ChevronDown from 'lucide-react-native/icons/chevron-down';
import ChevronUp from 'lucide-react-native/icons/chevron-up';
import { router } from 'expo-router';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { useIsRTL } from '@/i18n/direction';
import { BUBBLE_SELECTION_OFFSET, messageBubbleTopGap } from './bubble-layout';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ListRenderItemInfo,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewToken,
} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
  withTiming,
} from 'react-native-reanimated';

import { scheduleOnRN } from 'react-native-worklets';
import { MessageLayoutViewport, type MessageCellFrame } from './message-row-layout';
import { iconStrokeWidth } from '@/theme/icons';
import { radius, spacing, uiDensity, useThemeColors } from '@/theme';

import type { messages as messagesSchema } from '@/db/schema';
import { AppText } from '@/components/common/AppText';
import { CountBadge } from '@/components/common/CountBadge';
import { IconButton } from '@/components/common/IconButton';
import { ImageVisibilityStore } from '@/components/common/VisibilityAwareImage';
import { platform } from '@/platform';
import { overlayPresentation } from '@/services/presentation/overlays';
import { getTimelineTouchView } from '@/platform/timeline-touch-view';
import { useContactsMap } from '@/hooks/use-contacts';
import { MESSAGES_PAGE_SIZE, type MessageBoundary } from '@/hooks/use-messages';
import { useElectronHistoryPagination } from '@/hooks/use-electron-history-pagination';
import { markChatMessageListMounted } from '@/lib/perf/chat-open';
import { useProfilesMap } from '@/hooks/use-profile';
import {
  isNearMessageHistoryEdge,
  isNearMessageTail,
  messageHistoryPageRequest,
  MESSAGE_HISTORY_PREFETCH_VIEWPORTS,
  messageTailScrollMode,
  shouldMaintainVisibleMessagePosition,
  type MessageTailScrollMode,
} from '@/lib/chat/message-tail-follow';
import type { ReactionAggregate } from '@/lib/nostr/reactions';
import { attachmentLabel } from '@/lib/nostr/attachment-label';
import { resolveDisplayName } from '@/lib/nostr/display-name';
import { parseGroupAction } from '@/lib/nostr/group-messaging';
import { prepareMessagePresentation } from '@/lib/chat/message-presentation';
import { isMessageOrderNewer, type MessageOrderKey } from '@/lib/nostr/message-order';
import { formatDateSeparator, isDifferentDay } from '@/lib/time';
import type { MessageDelivery } from '@/stores/delivery-status.store';
import type { PendingAttachment } from '@/stores/pending-attachments.store';
import type { PreparedBubbleRenderItem } from '@/services/conversation/message-tail-cache';

import type { RemoteContentMode } from './BubbleBody';
import type { LiftedBubble } from './MessageActionMenu';
import {
  MESSAGE_HIGHLIGHT_CLEAR_MS,
  MESSAGE_HIGHLIGHT_REDUCED_CLEAR_MS,
  MessageBubble,
  type BubbleRect,
  type MessageBubbleReplyPreview,
} from './MessageBubble';
import { DatePill, DateSeparator } from './message-date-separator';
import { LoadedMessageWindowCache } from '@/lib/chat/loaded-message-window';
import { MessageListData, MessageListRowCache, type ListItem } from './message-list-data';
import { MessageListCell, MessageSendBubble, MessageSendLayoutContext, messageTailPadding } from './MessageListCell';
import { RemovingMessageRow } from './RemovingMessageRow';
import { includeRemovingMessages, messageInsertionIndex, useRemovingMessages } from './message-removal';
import type { ComposerInsets } from './composer-panel-scheduling';
import { MessageScrollControl, type MessageScrollControlHandle } from './MessageScrollControl';
import { measureMessageScrollOffset } from './message-scroll-layout';
import { IS_ELECTRON } from '@/lib/platform';
import { PendingAttachmentBubble } from './PendingAttachmentBubble';
import { GroupSystemMessage } from './GroupSystemMessage';
import {
  startsLoadedTimelineDay,
  startsLoadedSenderGroup,
  startsTimelineDay,
  timelineItemCreatedAt,
} from './message-timeline-boundary';

type MessageRow = typeof messagesSchema.$inferSelect;
const EMPTY_REMOVAL_WINDOW: MessageRow[] = [];

function isMessageFromSelf(
  message: MessageRow,
  fallbackPubkey: string,
  proximity: boolean,
): boolean {
  return proximity
    ? message.senderPubkey !== message.conversationKey
    : message.senderPubkey === fallbackPubkey;
}

function isGroupSystemMessage(message: MessageRow, group: boolean): boolean {
  if (!group) return false;
  const action = parseGroupAction(message.tags);
  return action.status === 'valid';
}

/** Full-width "Unread messages" band marking where the user last left off
 * (Telegram/Signal). Distinct from the content-hugging `DatePill` by spanning
 * the row; deliberately calm (`surfaceMuted`, not an alarm red) like the date
 * capsule family. Rendered once, above the first unread message. */
function UnreadDivider({ label, onLayout, viewRef }: {
  label: string;
  viewRef?: Ref<View>;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const c = useThemeColors();
  return (
    <View
      ref={viewRef}
      onLayout={onLayout}
      style={{
        marginVertical: spacing.sm,
        marginHorizontal: spacing.md,
        backgroundColor: c.surfaceMuted,
        borderRadius: radius.sm,
        paddingVertical: spacing.xs,
        alignItems: 'center',
      }}
    >
      <AppText variant="caption" tone="subtle">
        {label}
      </AppText>
    </View>
  );
}

function scrollClock() {
  return Date.now();
}

function useTimelineCaches(windowScope: string, selfPubkey: string, proximity: boolean) {
  return useMemo(() => ({
    scope: windowScope,
    messages: new LoadedMessageWindowCache((row) => isMessageFromSelf(row, selfPubkey, proximity)),
    rows: new MessageListRowCache(),
    removals: new LoadedMessageWindowCache((row) => isMessageFromSelf(row, selfPubkey, proximity)),
  }), [windowScope, selfPubkey, proximity]);
}

function useTimelineData(
  messageWindow: ReturnType<LoadedMessageWindowCache['read']>,
  displayedCount: number,
  pendingAttachments: Props['pendingAttachments'],
  bubbleRenderItemsById: Props['bubbleRenderItemsById'],
  oldestBoundaryCreatedAt: number | null | undefined,
  boundaryIsSelf: boolean | null | undefined,
  listItemCache: MessageListRowCache,
) {
  return useMemo(() => new MessageListData({
    window: messageWindow,
    count: displayedCount,
    pending: pendingAttachments,
    prepared: bubbleRenderItemsById,
    oldestBoundaryCreatedAt,
    boundaryIsSelf,
    cache: listItemCache,
  }), [messageWindow, displayedCount, pendingAttachments, bubbleRenderItemsById,
    oldestBoundaryCreatedAt, boundaryIsSelf, listItemCache]);
}

export type MessageListHandle = {
  scrollToMessage: (message: MessageRow) => void;
};

type Props = {
  ref?: Ref<MessageListHandle>;
  viewportRef?: Ref<View>;
  composerSendEntrance?: RefObject<string | null>;
  messages: MessageRow[];
  pendingAttachments: PendingAttachment[];
  /** Incremented only by an attachment send/retry on this mounted chat page. */
  pendingTailVersion: number;
  /** Incremented only by an upload failure on this mounted chat page. */
  pendingFailureVersion: number;
  accountPubkey: string;
  /** Pubkey used to classify own bubbles; defaults to the owning account. */
  selfPubkey?: string;
  proximity?: boolean;
  group?: boolean;
  /** Transport-local peer name used by Nearby quoted replies. */
  peerDisplayName?: string | null;
  conversationKey: string;
  /** Remote download policy for accepted, unresolved, or request content. */
  remoteContentMode: RemoteContentMode;
  reactionsByMessageId: Record<string, ReactionAggregate[]>;
  presentationsByMessageId: Readonly<
    Record<string, ReturnType<typeof prepareMessagePresentation>>
  >;
  bubbleRenderItemsById: Readonly<Record<string, PreparedBubbleRenderItem>>;
  deliveriesByMessageId: Record<string, MessageDelivery>;
  /** Reply targets that fall outside the loaded window (fetched by id). */
  referencedById: Record<string, MessageRow>;
  deletedMessageIds?: ReadonlySet<string>;
  deferRemovalAnimations?: boolean;
  onDisappearingMessagesVisible?: (ids: string[], seenAt: number) => Promise<void>;
  /** Load an older page (reaching the top of the list). */
  onLoadOlder: () => void;
  /** Load a newer page (anchored mode → reaching the bottom). */
  onLoadNewer: () => void;
  /** Whether older pages may still exist (drives the top spinner). */
  hasMore: boolean;
  /** Whether an older page is currently being read. */
  loadingOlder: boolean;
  /** Whether a historical window is paging toward the live tail. */
  loadingNewer: boolean;
  /** Whether newer pages exist between the window and the live tail. */
  hasMoreNewer: boolean;
  /** Creation time of the unrendered row immediately beyond the oldest edge. */
  oldestBoundary: MessageBoundary | null | undefined;
  tailJumpVersion: number;
  /** True while the window is centred on a jumped-to message (not the tail). */
  anchored: boolean;
  /** Whether the active window's queries have all resolved (both sides, when
   * anchored). A jump-open waits on this so it positions only once the target's
   * row index is final. */
  windowLoaded: boolean;
  /** Re-centre the window on a target message — used to reach a reply target or
   * search hit that's outside the current window without loading everything in
   * between. */
  onFocusAnchor: (anchor: { orderAt: number; id: string }) => void;
  /** Drop the anchor and return to the live newest window. */
  onJumpToTail: () => void;
  /** A message to scroll to + flash once it's in the window (a search jump). */
  focusMessageId?: string;
  /** Distinguishes repeated requests to scroll to the same message. */
  focusRequestId?: string;
  /** Frozen read cursor captured when the chat opened: `(order_at, id)`. The
   * first message strictly after it (same key the list sorts by) gets the
   * "unread messages" divider above it. Null → no divider (nothing read, or
   * nothing unread). The id is the final deterministic tie-breaker. */
  unreadBoundaryOrderAt?: number | null;
  unreadBoundaryId?: string | null;
  /** Exact oldest unread message, used as the divider and jump anchor. */
  firstUnreadOrderAt?: number | null;
  firstUnreadId?: string | null;
  /** Frozen unread count: gates the divider and bounds background preloading. */
  unreadCount?: number;
  /** Hide unread and newly-arrived markers while retaining ordinary scrolling. */
  showNewMessageIndicators?: boolean;
  onSwipeReply?: (message: MessageRow) => void;
  /** Long-press a bubble: hands up the message, its measured screen rect, and a
   * ready-to-render lifted copy (reply/attachment already resolved here). */
  onLongPress: (
    message: MessageRow,
    rect: BubbleRect,
    bubble: LiftedBubble,
  ) => void;
  /** Long-press a failed local upload into the shared action menu. */
  onLongPressPending: (
    pending: PendingAttachment,
    rect: BubbleRect,
    bubble: LiftedBubble,
  ) => void;
  onTapReaction: (message: MessageRow, reaction: ReactionAggregate) => void;
  onShowDelivery?: (messageId: string) => void;
  onRetryPending: (tempId: string) => void;
  onStopPending: (tempId: string) => void;
  onCancelPending: (tempId: string) => void;
  /** Selection mode (forwarding): when true, a tap toggles a message instead of
   * long-press/swipe; selected ids are tinted. */
  selectionMode?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (messageId: string) => void;
  /** Clear the composer that overlays the bottom of the list. */
  bottomInset: number;
  composerInsets?: ComposerInsets;
  composerOcclusionExtra?: SharedValue<number>;
  /** Clear the title bar that overlays the top of the list. */
  topInset: number;
  /** Attach secondary profile/contact live reads after native navigation while
   * retaining memory-cached names for the first interactive route commit. */
  liveDataEnabled?: boolean;
  /** Keep the mounted gesture tree stable while subscriptions pause on blur. */
  interactive?: boolean;
};

/** Bound reply animations by loaded message distance. Never page to seek. */
const MAX_SMOOTH_REPLY_DISTANCE = 50;

/** Keep normal history releases aligned with FlatList's cell batch. Waiting two
 * frames between batches gives input a chance to run without starving flings. */
const MESSAGE_CELL_RENDER_BATCH_PERIOD_MS = 32;
const UNREAD_DIVIDER_MIN_COUNT = 15;

const ANCHORED_VISIBLE_POSITION = { minIndexForVisible: 1 } as const;
// Drag-end precedes momentum-start. Keep the captured frame across that gap.
const SCROLL_MEDIA_RESUME_DELAY_MS = 100;
const DRAG_IDLE_DELAY_MS = 250;

export function MessageList({
  ref,
  viewportRef,
  composerSendEntrance,
  messages,
  pendingAttachments,
  pendingTailVersion,
  pendingFailureVersion,
  accountPubkey,
  selfPubkey = accountPubkey,
  proximity = false,
  group = false,
  peerDisplayName,
  conversationKey,
  remoteContentMode,
  reactionsByMessageId,
  presentationsByMessageId,
  bubbleRenderItemsById,
  deliveriesByMessageId,
  referencedById,
  deletedMessageIds,
  deferRemovalAnimations = false,
  onDisappearingMessagesVisible,
  onLoadOlder,
  onLoadNewer,
  hasMore,
  loadingOlder,
  loadingNewer,
  hasMoreNewer,
  oldestBoundary,
  tailJumpVersion,
  anchored,
  windowLoaded,
  onFocusAnchor,
  onJumpToTail,
  focusMessageId,
  focusRequestId,
  unreadBoundaryOrderAt,
  unreadBoundaryId,
  firstUnreadOrderAt,
  firstUnreadId: firstUnreadMessageId,
  unreadCount = 0,
  showNewMessageIndicators = true,
  onSwipeReply,
  onLongPress,
  onLongPressPending,
  onTapReaction,
  onShowDelivery,
  onRetryPending,
  onStopPending,
  onCancelPending,
  selectionMode,
  selectedIds,
  onToggleSelect,
  bottomInset,
  composerInsets,
  composerOcclusionExtra,
  topInset,
  liveDataEnabled = true,
  interactive = true,
}: Props) {
  const { t } = useTranslation();
  const dateTimeFormatPreferences = useDateTimePreferences();
  const c = useThemeColors();
  const groupRef = useRef(group);
  useEffect(() => {
    groupRef.current = group;
  }, [group]);
  const reducedMotion = useReducedMotion();
  const isRTL = useIsRTL();
  // All received messages move together; one mapper owns this transition
  // instead of installing a dormant selection mapper in every buffered row.
  const selectionShiftStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: withTiming(
      selectionMode ? BUBBLE_SELECTION_OFFSET * (isRTL ? -1 : 1) : 0,
      { duration: reducedMotion ? 0 : 200 },
    ) }],
  }));
  const boundaryIsSelf = oldestBoundary == null
    ? oldestBoundary
    : proximity
      ? oldestBoundary.senderPubkey !== conversationKey
      : oldestBoundary.senderPubkey === selfPubkey;
  const oldestBoundaryCreatedAt = oldestBoundary == null
    ? oldestBoundary
    : oldestBoundary.createdAt;
  const listRef = useRef<FlatList<ListItem>>(null);
  const composerInset = composerInsets?.inline ? undefined : composerInsets?.live;
  const settledComposerInset = composerInsets?.inline ? undefined : composerInsets?.settled;
  const composerRowExtra = composerInsets?.rowExtra;
  const measureInlineUnread = composerInsets?.inline === true && composerRowExtra != null;
  const timelineMotionStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -(composerInset?.value ?? 0) }],
  }));
  // Keep the scroll viewport behind the fixed fade when the input grows.
  const tailClearanceStyle = useAnimatedStyle(() => ({ height: composerRowExtra?.value ?? 0 }));
  const historyClearanceStyle = useAnimatedStyle(() => ({
    height: topInset + (settledComposerInset?.value ?? 0),
  }));
  const [imageVisibility] = useState(() =>
    Platform.OS === 'android' ? new ImageVisibilityStore() : null,
  );
  const hasTranslatedViewport = composerInset != null;
  const [NativeTimelineTouchView] = useState(getTimelineTouchView);
  const TimelineTouchView = hasTranslatedViewport ? NativeTimelineTouchView : null;
  const observesViewportClip = hasTranslatedViewport || imageVisibility != null || composerRowExtra != null;
  const scrollMetricsRef = useRef({
    offsetY: 0,
    viewportHeight: 0,
    contentHeight: 0,
  });
  const disappearingFrames = useRef(new Map<string, MessageCellFrame>());
  const observedDisappearingIds = useRef(new Set<string>());
  const pendingDisappearingObservations = useRef(new Map<string, number>());
  const visibleObserver = useRef<() => void>(() => {});
  const [sampleTimedScroll, setSampleTimedScroll] = useState(false);
  const hasDisappearingFrames = useSharedValue(false);
  const setTimedSampling = useCallback((active: boolean) => {
    hasDisappearingFrames.set(active);
    setSampleTimedScroll(active);
  }, [hasDisappearingFrames]);
  const [cellFrames] = useState(() => new Map<string, MessageCellFrame>());
  const [inlineDateFrames] = useState(() => new Map<string, MessageCellFrame>());
  const imageCandidates = useRef(new Set<string>());
  const viewportClip = useRef(topInset);
  const viewportRowExtra = useRef(0);
  const composerClipped = useRef(false);
  const viewableItemsRef = useRef<ViewToken<ListItem>[]>([]);
  const isFrameInViewport = useCallback((frame: MessageCellFrame | null | undefined) => {
    if (!frame) return false;
    const { offsetY, viewportHeight } = scrollMetricsRef.current;
    const visibleHeight = viewportHeight - viewportClip.current;
    return visibleHeight > 0 && frame.y < offsetY + visibleHeight &&
      frame.y + frame.height > offsetY + viewportRowExtra.current;
  }, []);
  const refreshImageVisibility = useCallback(() => {
    if (!imageVisibility) return;
    const visible = [];
    for (const key of imageCandidates.current) {
      if (isFrameInViewport(cellFrames.get(key))) visible.push(key);
    }
    imageVisibility.setVisible(visible);
  }, [cellFrames, imageVisibility, isFrameInViewport]);
  const recordCellFrame = useCallback((key: string, frame: MessageCellFrame | null) => {
    if (frame) {
      const previous = cellFrames.get(key);
      if (previous?.y === frame.y && previous.height === frame.height) return;
      cellFrames.set(key, frame);
    } else {
      cellFrames.delete(key);
    }
    if (imageVisibility?.isActive() && imageCandidates.current.has(key)) {
      imageVisibility.setRowVisible(key, isFrameInViewport(frame));
    }
    if (frame && disappearingFrames.current.has(key)) visibleObserver.current();
  }, [cellFrames, imageVisibility, isFrameInViewport]);
  const recordDisappearingFrame = useCallback((id: string, frame: MessageCellFrame | null) => {
    const key = `m:${id}`;
    const frames = disappearingFrames.current;
    if (!frame || frame.height <= 0) {
      if (frames.delete(key) && frames.size === 0) setTimedSampling(false);
      return;
    }
    if (observedDisappearingIds.current.has(id) || pendingDisappearingObservations.current.has(id)) return;
    const previous = frames.get(key);
    if (previous?.y === frame.y && previous.height === frame.height) return;
    frames.set(key, frame);
    if (!previous && frames.size === 1) setTimedSampling(true);
    visibleObserver.current();
  }, [setTimedSampling]);
  const scrollToMessageIndex = useCallback((
    id: string, index: number, viewPosition: number, animated: boolean,
  ) => {
    const inset = composerInset?.get() ?? 0;
    const rowExtra = composerRowExtra?.get() ?? 0;
    const bottomClearance = bottomInset + rowExtra;
    const adjusted = inset > 0 || rowExtra > 0;
    const height = scrollMetricsRef.current.viewportHeight;
    const frame = adjusted ? cellFrames.get(`m:${id}`) : undefined;
    if (frame && height > 0) {
      const space = Math.max(0, height - inset - topInset - bottomClearance - frame.height);
      listRef.current?.scrollToOffset({
        offset: Math.max(0, frame.y - bottomClearance - viewPosition * space),
        animated,
      });
      return;
    }
    listRef.current?.scrollToIndex({
      index,
      viewPosition,
      ...(adjusted && { viewOffset: bottomClearance - viewPosition * (inset + topInset + bottomClearance) }),
      animated,
    });
  }, [bottomInset, cellFrames, composerInset, composerRowExtra, topInset]);
  // Warm one page before the first interaction. Once the reader starts moving
  // toward history, keep paging by distance for the rest of the session instead
  // of requiring a fresh gesture for every page.
  const initialHistoryPrefetchRef = useRef(true);
  const continuousHistoryPagingRef = useRef(false);
  // Native content updates must not start a tail correction while the reader's
  // drag or momentum scroll is still in progress.
  const userScrollInProgressRef = useRef(false);
  const dragInProgressRef = useRef(false);
  const mediaIdleDeadline = useRef(0);
  const mediaResumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelMediaResume = useCallback(() => {
    if (mediaResumeTimer.current == null) return;
    clearTimeout(mediaResumeTimer.current);
    mediaResumeTimer.current = null;
  }, []);
  // Whether the list is currently pinned at the bottom. A ref so
  // pending-row layout corrections can read it without re-subscribing on every
  // scroll.
  const atBottomRef = useRef(true);
  useLayoutEffect(() => {
    markChatMessageListMounted(conversationKey);
    initialHistoryPrefetchRef.current = true;
    continuousHistoryPagingRef.current = false;
  }, [conversationKey]);
  const attachmentLabels = useMemo(
    () => ({
      file: t('conversations.attachment_file_preview'),
      image: t('conversations.attachment_image_preview'),
      video: t('conversations.attachment_video_preview'),
      voice: t('conversations.attachment_voice_preview'),
    }),
    [t],
  );
  // Local requests override the search/gallery target they originated from.
  // A new object also lets a repeated distant jump to the same id reposition.
  const [localFocus, setLocalFocus] = useState<{
    id: string;
    sourceFocusRequest: string | null;
    requestId: number;
  } | null>(null);
  const externalFocusRequest = focusMessageId ? focusRequestId ?? focusMessageId : null;
  const currentLocalFocus = localFocus?.sourceFocusRequest === externalFocusRequest ? localFocus : null;
  const activeFocusId = currentLocalFocus?.id ?? focusMessageId ?? null;
  const activeFocusRequest = currentLocalFocus ?? externalFocusRequest;
  const focusHandledRef = useRef<typeof activeFocusRequest>(null);
  const navigationSequenceRef = useRef(0);
  const cancelFocusPositioningRef = useRef<(() => void) | null>(null);
  const scrollRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTargetRef = useRef<{
    id: string;
    requestId: number;
    viewPosition: number;
    retries: number;
  } | null>(null);
  const cancelMessagePositioning = useCallback(() => {
    navigationSequenceRef.current += 1;
    cancelFocusPositioningRef.current?.();
    cancelFocusPositioningRef.current = null;
    if (scrollRetryTimerRef.current != null) clearTimeout(scrollRetryTimerRef.current);
    scrollRetryTimerRef.current = null;
    scrollTargetRef.current = null;
  }, []);
  useEffect(() => cancelMessagePositioning, [cancelMessagePositioning]);
  // RN Web can retain offsets for the same message keys after their indices
  // change. A direct window replacement needs a fresh measurement cache.
  const listWindowKey = currentLocalFocus
    ? `reply:${currentLocalFocus.requestId}`
    : activeFocusId ?? 'tail';
  const tailMode = activeFocusId == null && !anchored;
  // Keep unread navigation stable when the history page size changes.
  const showUnreadDivider = showNewMessageIndicators && unreadCount >= UNREAD_DIVIDER_MIN_COUNT;
  const pendingIdsSignature = pendingAttachments
    .map((pending) => pending.tempId)
    .join('|');
  // Existing pending items can join one frame after the DB rows (route/store
  // subscription timing). MVCP can then anchor a DB row instead of the
  // tail. Hide only that first pending layout, snap to offset 0 without
  // animation once its content size is known, then reveal. A send on this page
  // carries a new `pendingTailVersion` and follows the normal animated path.
  const [pendingInitialPosition, setPendingInitialPosition] = useState(() => ({
    idsSignature: pendingIdsSignature,
    tailVersion: pendingTailVersion,
    tailMode,
    ready: !tailMode || pendingAttachments.length === 0,
  }));
  if (
    pendingInitialPosition.idsSignature !== pendingIdsSignature ||
    pendingInitialPosition.tailVersion !== pendingTailVersion ||
    pendingInitialPosition.tailMode !== tailMode
  ) {
    const previousIds = new Set(
      pendingInitialPosition.idsSignature.length > 0
        ? pendingInitialPosition.idsSignature.split('|')
        : [],
    );
    const hasAddedPending = pendingAttachments.some(
      (pending) => !previousIds.has(pending.tempId),
    );
    const explicitTailRequest =
      pendingInitialPosition.tailVersion !== pendingTailVersion;
    setPendingInitialPosition({
      idsSignature: pendingIdsSignature,
      tailVersion: pendingTailVersion,
      tailMode,
      ready: !tailMode || !hasAddedPending || explicitTailRequest,
    });
  }
  const pendingInitialPositionRafRef = useRef<number | null>(null);
  const pendingRemovalPinRafRef = useRef<number | null>(null);
  const pinTailAfterPendingRemovalRef = useRef(false);

  const previousContentLayout = useRef<{
    width: number;
    height: number;
    clearance: number;
    rowCount: number;
    windowScope: string;
  } | null>(null);
  const clearanceOnlyResize = useRef(false);
  const deferredNewerEdge = useRef(false);

  function handleContentSizeChange(width: number, contentHeight: number) {
    scrollMetricsRef.current.contentHeight = contentHeight;
    if (settledComposerInset || composerRowExtra) {
      const clearance = topInset + (settledComposerInset?.get() ?? 0) + (composerRowExtra?.get() ?? 0);
      const rowCount = data.length;
      const previous = previousContentLayout.current;
      previousContentLayout.current = { width, height: contentHeight, clearance, rowCount, windowScope };
      if (previous) {
        const sameWindow = previous.windowScope === windowScope && previous.rowCount === rowCount &&
          previous.width === width;
        if (!sameWindow || previous.height !== contentHeight) {
          const clearanceDelta = clearance - previous.clearance;
          // Staged arrivals can replace the data object without changing the
          // rows in the viewport. Compare the laid-out content at this edge.
          clearanceOnlyResize.current = sameWindow && clearanceDelta !== 0 &&
            Math.abs(contentHeight - previous.height - clearanceDelta) < 1;
          if (!clearanceOnlyResize.current) deferredNewerEdge.current = false;
        }
      }
      if (clearanceOnlyResize.current) {
        refreshVisibleMessageChrome();
        return;
      }
    }
    if (!pendingInitialPosition.ready && tailMode) {
      if (userScrollInProgressRef.current || !atBottomRef.current) {
        setPendingInitialPosition((current) =>
          current.ready ? current : { ...current, ready: true },
        );
      } else {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
        if (pendingInitialPositionRafRef.current != null) {
          cancelAnimationFrame(pendingInitialPositionRafRef.current);
        }
        pendingInitialPositionRafRef.current = requestAnimationFrame(() => {
          if (!userScrollInProgressRef.current && atBottomRef.current) {
            listRef.current?.scrollToOffset({ offset: 0, animated: false });
          }
          pendingInitialPositionRafRef.current = null;
          setPendingInitialPosition((current) =>
            current.ready ? current : { ...current, ready: true },
          );
        });
      }
    }

    // The released row is now in the native list. Issue the tail correction
    // exactly once from this committed content-size event; a timer-based second
    // animated scroll restarts iOS momentum and visibly stalls halfway through.
    if (
      pendingInitialPosition.ready &&
      pendingTailScrollAfterReleaseRef.current != null &&
      !anchored &&
      stagedCount === 0
    ) {
      const scrollMode = pendingTailScrollAfterReleaseRef.current;
      pendingTailScrollAfterReleaseRef.current = null;
      if (!userScrollInProgressRef.current) {
        listRef.current?.scrollToOffset({
          offset: 0,
          animated: scrollMode === 'animated',
        });
      }
    }

    // Removing the final pending row can make MVCP preserve the adjacent bubble
    // by converting the removed cell's height into scroll offset. When
    // the user discarded from the tail, reset that compensation only after the
    // new content size is committed, so no empty cell-height gap remains.
    if (pinTailAfterPendingRemovalRef.current) {
      if (userScrollInProgressRef.current || !atBottomRef.current) {
        pinTailAfterPendingRemovalRef.current = false;
      } else {
        listRef.current?.scrollToOffset({ offset: 0, animated: false });
        if (pendingRemovalPinRafRef.current != null) {
          cancelAnimationFrame(pendingRemovalPinRafRef.current);
        }
        pendingRemovalPinRafRef.current = requestAnimationFrame(() => {
          if (!userScrollInProgressRef.current && atBottomRef.current) {
            listRef.current?.scrollToOffset({ offset: 0, animated: false });
          }
          pendingRemovalPinRafRef.current = null;
          pinTailAfterPendingRemovalRef.current = false;
        });
      }
    }

    const { viewportHeight } = scrollMetricsRef.current;
    if (viewportHeight > 0 && contentHeight <= viewportHeight) {
      requestOlderFromScroll(true);
    }
  }

  useEffect(
    () => () => {
      if (pendingInitialPositionRafRef.current != null) {
        cancelAnimationFrame(pendingInitialPositionRafRef.current);
      }
      if (pendingRemovalPinRafRef.current != null) {
        cancelAnimationFrame(pendingRemovalPinRafRef.current);
      }
    },
    [],
  );
  // Briefly highlight a row after jumping to it. The `tick` bumps on every flash
  // so re-tapping the same reply re-fires the animation (a bare id wouldn't change).
  const [flashTarget, setFlashTarget] = useState<{
    id: string;
    tick: number;
  } | null>(null);
  const flashTickRef = useRef(0);
  const highlightTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollControlRef = useRef<MessageScrollControlHandle>(null);
  // Inverted lists open pinned to the bottom on the very first frame, so a
  // normal open needs no cover. The one exception is opening straight into a
  // search jump (`focusMessageId`): the anchored window first lays out at its
  // newest end, then we scrollToIndex to the target — cover only that single
  // reposition so it isn't seen as a flash.
  const [ready, setReady] = useState(() => !focusMessageId);
  // Where the unread divider lies relative to the viewport: 'above' (higher up
  // / older-ward), 'below' (toward the newest), or null when it's on screen or
  // absent. Drives the jump-to-unread button.
  const [unreadDir, setUnreadDir] = useState<'above' | 'below' | null>(null);
  const unreadDirectionRef = useRef<typeof unreadDir>(null);
  const inlineUnreadDivider = useRef<View>(null);
  const unreadDividerFrame = useRef<{ key: string; layout: MessageCellFrame } | null>(null);
  const unreadMessageKey = useRef<string | null>(null);
  // Floating sticky date header: the date of the topmost visible message,
  // shown while scrolling and faded out once the list settles / hits bottom.
  // It animates with a directional crossfade — the outgoing capsule slides up
  // and out, then the new one rises from below — to echo the inline separator
  // being pushed up from below (Telegram-style), instead of snapping the text.
  const [floatingDate, setFloatingDate] = useState<string | null>(null);
  const floatingOpacity = useSharedValue(0);
  const floatingTransY = useSharedValue(0);
  const floatingHideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Two independent suppressors of the floating header: `active` (the user is
  // scrolling and not at the bottom) and `dupe` (the topmost visible message is
  // a day-start, so its own inline separator is already on screen and a floating
  // copy would just duplicate it). It shows only when active && !dupe.
  const floatingActiveRef = useRef(false);
  const floatingDupeRef = useRef(false);
  // The date the header *wants* to show (topmost visible day) vs. the one it is
  // currently rendering, and whether it is presently faded in.
  const floatingTargetRef = useRef<string | null>(null);
  const floatingTimestampRef = useRef<number | null>(null);
  useEffect(() => {
    if (floatingTimestampRef.current == null) return;
    const label = formatDateSeparator(floatingTimestampRef.current, dateTimeFormatPreferences);
    floatingTargetRef.current = label;
    setFloatingDate(previous => previous == null ? null : label);
  }, [dateTimeFormatPreferences, t]);
  const displayedDateRef = useRef<string | null>(null);
  const floatingVisibleRef = useRef(false);
  // The newest message id that's released into the rendered list. Incoming
  // messages that arrive while the user is reading history (scrolled up) are
  // *not* inserted immediately — that jolts the list and breaks reading — they
  // stay staged just past this boundary and only get revealed when the user
  // returns to the bottom (scroll or button). null = release everything (the
  // common at-bottom case).
  const [releasedNewest, setReleasedNewest] = useState<MessageOrderKey | null>(null);
  // Whether the reader is close enough to the bottom that new messages should
  // join the visible tail immediately, independently of scroll direction.
  const nearTailRef = useRef(true);
  // The newest tail message we've already accounted for, so we can tell a real
  // new arrival from an older page being prepended.
  const prevNewestRef = useRef<{ id: string; orderAt: number } | null>(null);
  const pendingTailScrollAfterReleaseRef = useRef<MessageTailScrollMode>(null);

  const updateTailPosition = useCallback((offsetY: number) => {
    scrollControlRef.current?.updateOffset(offsetY);
    nearTailRef.current = isNearMessageTail(offsetY);
    atBottomRef.current = !userScrollInProgressRef.current && offsetY < 24;
  }, []);

  const mediaFocus = useRef<'initial' | 'active' | 'blurred'>('initial');
  useLayoutEffect(() => {
    if (!imageVisibility) return;
    const previous = mediaFocus.current;
    if (!liveDataEnabled) {
      if (previous !== 'initial') mediaFocus.current = 'blurred';
      imageVisibility.setActive(false);
    } else {
      mediaFocus.current = 'active';
    }

    // A gesture from the old focus session may have ended without a native
    // event. A fresh session gets its own drag and momentum events.
    if (mediaFocus.current === 'blurred' || previous === 'blurred') {
      dragInProgressRef.current = false;
      userScrollInProgressRef.current = false;
      updateTailPosition(scrollMetricsRef.current.offsetY);
    }

    if (liveDataEnabled) {
      const atRest = !userScrollInProgressRef.current;
      if (atRest) refreshImageVisibility();
      imageVisibility.setActive(atRest);
    }
    return cancelMediaResume;
  }, [cancelMediaResume, imageVisibility, liveDataEnabled, refreshImageVisibility, updateTailPosition]);

  const interruptedListScroll = useRef(false);
  const attachTimelineList = useCallback((instance: FlatList<ListItem> | null) => {
    // Removing the scroll view can send cancellation directly to that child.
    // The replacement should never inherit the removed view's gesture state.
    if (!instance && listRef.current &&
        (dragInProgressRef.current || userScrollInProgressRef.current)) {
      interruptedListScroll.current = true;
      dragInProgressRef.current = false;
      userScrollInProgressRef.current = false;
      cancelMediaResume();
      imageCandidates.current.clear();
      imageVisibility?.setVisible([]);
    }

    listRef.current = instance;
    if (instance && interruptedListScroll.current) {
      interruptedListScroll.current = false;
      scrollMetricsRef.current.offsetY = 0;
      atBottomRef.current = true;
      nearTailRef.current = true;
      imageVisibility?.setActive(mediaFocus.current === 'active');
    }
  }, [cancelMediaResume, imageVisibility]);

  const updateScrollPosition = useCallback((event: NativeScrollEvent) => {
    const metrics = scrollMetricsRef.current;
    const movingOlder = event.contentOffset.y > metrics.offsetY;
    metrics.offsetY = event.contentOffset.y;
    metrics.viewportHeight = event.layoutMeasurement.height;
    metrics.contentHeight = event.contentSize.height;
    updateTailPosition(metrics.offsetY);
    return movingOlder;
  }, [updateTailPosition]);

  // Pausing implies that media can play again. Only the native touch
  // boundary can tell a held drag from a cancellation.
  function resumeMediaAfterIdle(delay: number) {
    if (!imageVisibility || !liveDataEnabled) return;
    mediaIdleDeadline.current = scrollClock() + delay;
    if (mediaResumeTimer.current != null) return;
    const checkIdle = () => {
      const remaining = mediaIdleDeadline.current - scrollClock();
      if (remaining > 0) {
        mediaResumeTimer.current = setTimeout(checkIdle, remaining);
        return;
      }
      mediaResumeTimer.current = null;
      if (!TimelineTouchView && dragInProgressRef.current) {
        dragInProgressRef.current = false;
        finishScrollActivity();
      }
      refreshImageVisibility();
      imageVisibility.setActive(true);
    };
    mediaResumeTimer.current = setTimeout(checkIdle, delay);
  }

  function handleTouchCancel() {
    if (!dragInProgressRef.current) return;
    dragInProgressRef.current = false;
    finishScrollActivity();
    cancelMediaResume();
    resumeMediaAfterIdle(SCROLL_MEDIA_RESUME_DELAY_MS);
  }

  function finishScrollActivity() {
    userScrollInProgressRef.current = false;
    updateTailPosition(scrollMetricsRef.current.offsetY);
    if (atBottomRef.current) clearFloatingActive();
    else scheduleFloatingDateHide();
  }

  function beginUserScroll() {
    cancelMediaResume();
    imageVisibility?.setActive(false);
    userScrollInProgressRef.current = true;
    continuousHistoryPagingRef.current = true;
  }

  function handleScrollBeginDrag() {
    dragInProgressRef.current = true;
    beginUserScroll();
    resumeMediaAfterIdle(DRAG_IDLE_DELAY_MS);
    scrollControlRef.current?.beginUserScroll();
    cancelMessagePositioning();
    focusHandledRef.current = activeFocusRequest;
    setReady(true);
    // Treat a deliberate gesture as leaving the tail until its final offset is
    // known. This prevents an async row commit from racing the first scroll tick.
    atBottomRef.current = false;
    nearTailRef.current = false;
    if (scrollMetricsRef.current.offsetY >= 24) activateFloatingDate(false);
  }

  function handleMomentumScrollBegin() {
    dragInProgressRef.current = false;
    beginUserScroll();
    if (scrollMetricsRef.current.offsetY >= 24) activateFloatingDate(false);
  }

  function requestOlderFromScroll(fillShortViewport = false) {
    const decision = messageHistoryPageRequest({
      ready: ready && windowLoaded,
      hasMore,
      loading: loadingOlder,
      continuous: continuousHistoryPagingRef.current || fillShortViewport,
      initialAvailable: initialHistoryPrefetchRef.current,
    });
    if (!decision.request) return;
    if (decision.consumeInitial) {
      initialHistoryPrefetchRef.current = false;
    }
    onLoadOlder();
  }

  useEffect(() => {
    if (!windowLoaded || activeFocusId != null) return;
    const frame = requestAnimationFrame(() => requestOlderFromScroll());
    return () => cancelAnimationFrame(frame);
    // This is the one post-hydration prefetch. Later pages are driven by the
    // distance callbacks and must not turn a state change into an eager loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowLoaded]);

  function handleScrollSettled(
    event: NativeSyntheticEvent<NativeScrollEvent>,
    endedDrag: boolean,
  ) {
    dragInProgressRef.current = false;
    userScrollInProgressRef.current = false;
    cancelMediaResume();
    resumeMediaAfterIdle(SCROLL_MEDIA_RESUME_DELAY_MS);
    const {
      contentOffset,
      contentSize,
      layoutMeasurement,
    } = event.nativeEvent;
    updateScrollPosition(event.nativeEvent);
    if (disappearingFrames.current.size) visibleObserver.current();
    // A drag can end at the Android edge without changing the scroll offset.
    if (endedDrag && ready && deferredNewerEdge.current && contentOffset.y <= 0) {
      replayDeferredNewerEdge();
    }
    if (atBottomRef.current) clearFloatingActive();
    else scheduleFloatingDateHide();

    // The edge callback only fires after its final cell has rendered.
    // A fast fling can reach the physical edge before that happens and leave no
    // further scroll event to retry it, so settled gestures perform one guarded
    // edge check. useMessages deduplicates repeated requests for the same page.
    if (
      isNearMessageHistoryEdge({
        offsetY: contentOffset.y,
        contentHeight: contentSize.height,
        viewportHeight: layoutMeasurement.height,
      })
    ) {
      requestOlderFromScroll();
    }
  }

  const windowScope = `${accountPubkey}\0${conversationKey}\0${listWindowKey}\0${tailJumpVersion}`;
  const listCaches = useTimelineCaches(windowScope, selfPubkey, proximity);
  const messageWindow = listCaches.messages.read(messages);
  const releasedIdx = useMemo(() => {
    const position = releasedNewest == null ? -1 : messageWindow.position(releasedNewest.id);
    // A deleted boundary may have newer staged arrivals after it. Keep those
    // staged and locate the preceding row by the original chronology cursor.
    const stored = releasedNewest && deletedMessageIds?.has(releasedNewest.id)
      ? messageInsertionIndex(messages, releasedNewest) - 1
      : position < 0 ? messages.length - 1 : position;
    const lastSelf = messageWindow.lastSelf == null ? -1 : messageWindow.position(messageWindow.lastSelf.id);
    return Math.max(stored, lastSelf);
  }, [deletedMessageIds, messageWindow, messages, releasedNewest]);
  const displayedCount = anchored ? messages.length : releasedIdx + 1;
  // How many messages are staged just past the boundary — drives the badge.
  const stagedCount = anchored ? 0 : messages.length - (releasedIdx + 1);

  /** Reveal all staged messages by advancing the boundary to the newest. */
  function releaseStaged() {
    const newest = messages.at(-1);
    if (newest) setReleasedNewest({ id: newest.id, orderAt: newest.orderAt });
  }

  function requestNewerFromScroll() {
    if (!ready) return;
    if (hasMoreNewer) onLoadNewer();
    else if (stagedCount > 0) releaseStaged();
  }

  function replayDeferredNewerEdge() {
    clearanceOnlyResize.current = false;
    deferredNewerEdge.current = false;
    requestNewerFromScroll();
  }

  const flash = useCallback((id: string) => {
    flashTickRef.current += 1;
    setFlashTarget({ id, tick: flashTickRef.current });
    if (highlightTimer.current) clearTimeout(highlightTimer.current);
    highlightTimer.current = setTimeout(
      () => setFlashTarget(null),
      reducedMotion
        ? MESSAGE_HIGHLIGHT_REDUCED_CLEAR_MS
        : MESSAGE_HIGHLIGHT_CLEAR_MS,
    );
  }, [reducedMotion]);
  useEffect(
    () => () => {
      if (highlightTimer.current) clearTimeout(highlightTimer.current);
    },
    [],
  );

  // Drives the cover + the "stop waiting" safety net for a jump. Re-armed on every
  // new focus request. The timeout reveals the conversation even if the target
  // cannot be loaded, so focus navigation cannot leave the screen covered.
  const [focusExpired, setFocusExpired] = useState(false);
  const prevActiveFocusRef = useRef(activeFocusRequest);
  useEffect(() => {
    if (activeFocusId == null) {
      prevActiveFocusRef.current = null; // so re-focusing the same id later re-arms
      return;
    }
    if (activeFocusRequest !== prevActiveFocusRef.current) {
      prevActiveFocusRef.current = activeFocusRequest;
      setReady(false);
      setFocusExpired(false);
    }
    const t = setTimeout(() => {
      setReady(true);
      setFocusExpired(true);
    }, 1000);
    return () => clearTimeout(t);
  }, [activeFocusId, activeFocusRequest]);

  function scrollToBottom() {
    cancelMessagePositioning();
    if (anchored) {
      // From a jumped-to (anchored) window, "jump to latest" just **drops the
      // anchor and reloads the live tail** — a fresh small window, never paging
      // forward through everything in between (which would be endless from a very
      // old message). Don't animate-scroll the stale anchored content here (that's
      // the visible "long scroll"); the anchored→tail effect lands at the newest,
      // without animation, once the tail window is in.
      onJumpToTail();
      return;
    }
    if (stagedCount > 0) {
      pendingTailScrollAfterReleaseRef.current = 'animated';
      releaseStaged();
      return;
    }
    releaseStaged();
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }

  // Directional crossfade: the capsule rests at translateY 0; it leaves by
  // sliding up (−SLIDE) and enters by rising from below (+SLIDE), echoing the
  // inline separator that pushes it up.
  const FLOAT_SLIDE = 8;
  function floatIn() {
    floatingTransY.value = FLOAT_SLIDE; // jump below, then rise to rest
    floatingTransY.value = withTiming(0, {
      duration: 180,
      easing: Easing.out(Easing.quad),
    });
    floatingOpacity.value = withTiming(1, {
      duration: 180,
      easing: Easing.out(Easing.quad),
    });
  }
  function floatOut(after?: () => void) {
    floatingTransY.value = withTiming(-FLOAT_SLIDE, {
      duration: 140,
      easing: Easing.in(Easing.quad),
    });
    floatingOpacity.value = withTiming(
      0,
      { duration: 140, easing: Easing.in(Easing.quad) },
      (finished) => {
        if (finished && after) runOnJS(after)();
      },
    );
  }

  /** Push a new label into the header (it fades in via the floatingDate effect). */
  function commitFloatingText(next: string) {
    displayedDateRef.current = next;
    setFloatingDate(next);
  }

  /** Reconcile the header from its suppressors + target date. */
  function reconcileFloating() {
    const visible = floatingActiveRef.current && !floatingDupeRef.current;
    if (!visible) {
      if (floatingVisibleRef.current) {
        floatingVisibleRef.current = false;
        floatOut();
      }
      return;
    }
    const next = floatingTargetRef.current;
    if (next == null) return;
    if (next === displayedDateRef.current) {
      if (!floatingVisibleRef.current) {
        floatingVisibleRef.current = true;
        floatIn();
      }
      return;
    }
    // The label needs to change while staying visible: slide the old one out,
    // then swap the text (the effect fades the new one in). If it's currently
    // hidden, swap straight away.
    if (floatingVisibleRef.current) {
      floatingVisibleRef.current = false;
      floatOut(() => commitFloatingText(next));
    } else {
      commitFloatingText(next);
    }
  }

  // Fade the (new) label in once it has rendered, so the rise never shows the
  // stale text for a frame.
  useEffect(() => {
    if (floatingDate == null) return;
    if (floatingActiveRef.current && !floatingDupeRef.current) {
      floatingVisibleRef.current = true;
      floatIn();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floatingDate]);

  /** Show the floating date without doing timer work on every scroll event. */
  function activateFloatingDate(autoHide: boolean) {
    if (floatingHideTimer.current) clearTimeout(floatingHideTimer.current);
    floatingHideTimer.current = null;
    if (!floatingActiveRef.current) {
      floatingActiveRef.current = true;
      reconcileFloating();
    }
    if (autoHide) scheduleFloatingDateHide();
  }

  function scheduleFloatingDateHide() {
    if (floatingHideTimer.current) clearTimeout(floatingHideTimer.current);
    floatingHideTimer.current = setTimeout(() => {
      floatingHideTimer.current = null;
      floatingActiveRef.current = false;
      reconcileFloating();
    }, 1400);
  }

  /** Hide the floating header immediately (e.g. the list returned to bottom). */
  function clearFloatingActive() {
    if (!floatingActiveRef.current && floatingHideTimer.current == null) return;
    floatingActiveRef.current = false;
    if (floatingHideTimer.current) {
      clearTimeout(floatingHideTimer.current);
      floatingHideTimer.current = null;
    }
    reconcileFloating();
  }

  useEffect(
    () => () => {
      if (floatingHideTimer.current) clearTimeout(floatingHideTimer.current);
    },
    [],
  );

  const floatingStyle = useAnimatedStyle(() => ({
    opacity: floatingOpacity.value,
    transform: [{ translateY: floatingTransY.value }],
  }));

  // FlatList still reports its full layout viewport. Reuse those candidates
  // for the clipped viewport and only update React when the result changes.
  const lastFloatingRow = useRef<{
    key: string;
    index: number;
    timestamp: number;
    data: MessageListData;
    hasInlineDate: boolean;
  } | null>(null);
  const refreshVisibleMessageChrome = useRef(() => {
    const clipped = composerClipped.current;
    let minIdx = Infinity;
    let maxIdx = -Infinity;
    let topIdx = -Infinity;
    let topMsg: MessageRow | null = null;
    for (const token of viewableItemsRef.current) {
      if (token.index == null || !token.isViewable) continue;
      const frame = clipped ? cellFrames.get(token.key) : undefined;
      if (frame && !isFrameInViewport(frame)) continue;
      minIdx = Math.min(minIdx, token.index);
      maxIdx = Math.max(maxIdx, token.index);
      const item = token.item;
      if (token.index > topIdx && item.kind === 'message' && !isGroupSystemMessage(item.message, groupRef.current)) {
        topIdx = token.index;
        topMsg = item.message;
      }
    }
    const unreadIndex = firstUnreadIndexRef.current;
    let direction: typeof unreadDir = unreadIndex == null || maxIdx < minIdx ? null
      : unreadIndex > maxIdx ? 'above'
      : unreadIndex < minIdx ? 'below'
      : null;
    const divider = unreadDividerFrame.current;
    if (direction == null && unreadIndex != null && clipped && inlineUnreadDivider.current) {
      // The tail spacer can move the marker without resizing its DOM node.
      const marker = inlineUnreadDivider.current.getBoundingClientRect?.();
      const viewport = listRef.current?.getScrollableNode()?.getBoundingClientRect?.();
      if (marker && marker.height > 0 && viewport && viewport.height > 0) {
        if (marker.bottom <= viewport.top + viewportClip.current) direction = 'above';
        else if (marker.top >= viewport.bottom - bottomInset - viewportRowExtra.current) direction = 'below';
      }
    } else if (direction == null && unreadIndex != null && clipped && divider?.key === unreadMessageKey.current) {
      const cell = cellFrames.get(divider.key);
      if (cell) {
        // CellRenderer flips this row back upright. Convert the marker's
        // cell-local coordinates to the inverted scroll-content coordinates.
        const { y, height } = divider.layout;
        const start = cell.y + cell.height - y - height;
        const { offsetY, viewportHeight } = scrollMetricsRef.current;
        if (start >= offsetY + viewportHeight - viewportClip.current) direction = 'above';
        else if (start + height <= offsetY + viewportRowExtra.current) direction = 'below';
      }
    }
    if (direction !== unreadDirectionRef.current) {
      unreadDirectionRef.current = direction;
      setUnreadDir(direction);
    }
    if (!topMsg) {
      lastFloatingRow.current = null;
      return;
    }
    const arr = dataRef.current;
    const key = `m:${topMsg.id}`;
    const last = lastFloatingRow.current;
    const rowChanged = last?.key !== key || last.index !== topIdx ||
      last.timestamp !== topMsg.createdAt || last.data !== arr;
    let hasInlineDate = last?.hasInlineDate ?? false;
    if (rowChanged) {
      floatingTimestampRef.current = topMsg.createdAt;
      floatingTargetRef.current = formatDateSeparator(topMsg.createdAt);
      // Match the inline day boundary without repeating the scan as the clip moves.
      let older: MessageRow | undefined;
      for (let index = topIdx + 1; index < arr.length; index += 1) {
        const candidate = arr[index];
        if (candidate.kind === 'message' && !isGroupSystemMessage(candidate.message, groupRef.current)) {
          older = candidate.message;
          break;
        }
      }
      hasInlineDate = !older || isDifferentDay(topMsg.createdAt, older.createdAt);
      lastFloatingRow.current = { key, index: topIdx, timestamp: topMsg.createdAt, data: arr, hasInlineDate };
    }

    const cell = clipped ? cellFrames.get(key) : undefined;
    const date = cell ? inlineDateFrames.get(key) : undefined;
    const inlineDateVisible = cell && date ? isFrameInViewport({
      y: cell.y + cell.height - date.y - date.height,
      height: date.height,
    }) : hasInlineDate;
    if (rowChanged || floatingDupeRef.current !== inlineDateVisible) {
      floatingDupeRef.current = inlineDateVisible;
      reconcileFloating();
    }
  }).current;
  const recordInlineDate = useCallback((key: string, frame: MessageCellFrame | null) => {
    if (frame) inlineDateFrames.set(key, frame);
    else inlineDateFrames.delete(key);
    if (composerClipped.current && lastFloatingRow.current?.key === key) refreshVisibleMessageChrome();
  }, [inlineDateFrames, refreshVisibleMessageChrome]);
  const disappearingObserver = useRef<typeof onDisappearingMessagesVisible>(undefined);
  const writingDisappearingObservations = useRef(false);
  const disappearingRetry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const disappearingRetryDelay = useRef(500);
  const observeDisappearingRows = useCallback(() => {
    const observe = disappearingObserver.current;
    const frames = disappearingFrames.current;
    const pending = pendingDisappearingObservations.current;
    if ((!frames.size && !pending.size) || !observe ||
        platform.appState.currentState() !== 'active' || platform.notifications.shouldNotifyNow()) return;
    const observed = observedDisappearingIds.current;
    if (frames.size && !overlayPresentation.getSnapshot()) {
      const { offsetY, viewportHeight } = scrollMetricsRef.current;
      const viewportStart = offsetY + bottomInset + (composerRowExtra?.get() ?? 0) + (composerOcclusionExtra?.get() ?? 0);
      const viewportEnd = offsetY + viewportHeight - topInset - (composerInset?.get() ?? 0);
      const visibleHeight = viewportEnd - viewportStart;
      if (visibleHeight > 0) {
        const now = scrollClock();
        for (const [key, bubble] of frames) {
          const cell = cellFrames.get(key);
          if (!cell) continue;
          const start = cell.y + bubble.y;
          const end = start + bubble.height;
          const visible = Math.min(end, viewportEnd) - Math.max(start, viewportStart);
          if (visible * 2 < Math.min(bubble.height, visibleHeight)) continue;
          pending.set(key.slice(2), now);
          frames.delete(key);
        }
        if (frames.size === 0) setTimedSampling(false);
      }
    }
    // A real sighting survives a scroll. Backoff gates writes, not observation.
    if (!pending.size || writingDisappearingObservations.current || disappearingRetry.current !== undefined) return;
    writingDisappearingObservations.current = true;
    const byTime = new Map<number, string[]>();
    for (const [id, seenAt] of pending) {
      const group = byTime.get(seenAt);
      if (group) group.push(id);
      else byTime.set(seenAt, [id]);
    }
    let failed = false;
    void Promise.all([...byTime].map(async ([seenAt, group]) => {
      try {
        await observe(group, seenAt);
        for (const id of group) {
          pending.delete(id);
          observed.add(id);
        }
      } catch {
        failed = true;
      }
    })).then(() => {
      writingDisappearingObservations.current = false;
      if (!failed) {
        disappearingRetryDelay.current = 500;
        if (pending.size) visibleObserver.current();
        return;
      }
      if (!disappearingObserver.current) return;
      disappearingRetry.current = setTimeout(() => {
        disappearingRetry.current = undefined;
        visibleObserver.current();
      }, disappearingRetryDelay.current);
      disappearingRetryDelay.current = Math.min(8000, disappearingRetryDelay.current * 2);
    });
  }, [bottomInset, cellFrames, composerInset, composerRowExtra, composerOcclusionExtra, setTimedSampling, topInset]);
  useLayoutEffect(() => {
    visibleObserver.current = observeDisappearingRows;
    disappearingObserver.current = ready && pendingInitialPosition.ready && liveDataEnabled
      ? onDisappearingMessagesVisible : undefined;
    observeDisappearingRows();
    return () => { disappearingObserver.current = undefined; };
  }, [ready, pendingInitialPosition.ready, liveDataEnabled, observeDisappearingRows, onDisappearingMessagesVisible]);
  useEffect(() => {
    if (!onDisappearingMessagesVisible) return;
    const offAppState = platform.appState.addChangeListener(state => {
      if (state === 'active') visibleObserver.current();
    });
    const refresh = () => visibleObserver.current();
    const offReturn = platform.notifications.addUserReturnedListener(refresh);
    const offOverlay = overlayPresentation.subscribe(refresh);
    return () => {
      clearTimeout(disappearingRetry.current);
      disappearingRetry.current = undefined;
      offAppState();
      offReturn();
      offOverlay();
    };
  }, [onDisappearingMessagesVisible]);

  const handleViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: ViewToken<ListItem>[] }) => {
      viewableItemsRef.current = viewableItems;
      visibleObserver.current();
      if (imageVisibility) {
        imageCandidates.current = new Set(viewableItems.filter((item) => item.isViewable).map((item) => item.key));
        if (imageVisibility.isActive()) refreshImageVisibility();
      }
      refreshVisibleMessageChrome();
    },
  ).current;
  const [setViewportClip] = useState(() => (clip: number, hasComposerClip: boolean, rowExtra = 0) => {
    const clipChanged = viewportClip.current !== clip || viewportRowExtra.current !== rowExtra;
    const composerClipChanged = composerClipped.current !== hasComposerClip;
    if (!clipChanged && !composerClipChanged) return;
    viewportClip.current = clip;
    viewportRowExtra.current = rowExtra;
    composerClipped.current = hasComposerClip;
    if (clipChanged && imageVisibility?.isActive()) refreshImageVisibility();
    if (hasComposerClip || composerClipChanged) {
      visibleObserver.current();
      refreshVisibleMessageChrome();
    }
  });

  const [observeComposerMovement] = useState(() => () => visibleObserver.current());
  // Sample live keyboard and composer clipping only while an unread timed
  // bubble is mounted. Other list consumers keep their settled-inset path.
  useAnimatedReaction(
    () => hasDisappearingFrames.value
      ? [composerInset?.value ?? 0, composerOcclusionExtra?.value ?? 0, composerRowExtra?.value ?? 0]
      : null,
    (insets, previous) => {
      if (insets && (insets[0] !== previous?.[0] || insets[1] !== previous?.[1] || insets[2] !== (previous?.[2] ?? 0))) {
        scheduleOnRN(observeComposerMovement);
      }
    },
  );
  // Reuse native cell layouts and cross to JS only when the composer settles.
  useAnimatedReaction(
    () => {
      if (!observesViewportClip) return null;
      const inset = settledComposerInset?.value ?? 0;
      const rowExtra = composerRowExtra?.value ?? 0;
      return { clip: topInset + inset, hasComposerClip: inset > 0 || rowExtra > 0, rowExtra };
    },
    (viewport, previous) => {
      if (viewport && (viewport.clip !== previous?.clip || viewport.hasComposerClip !== previous.hasComposerClip ||
          viewport.rowExtra !== previous.rowExtra)) {
        scheduleOnRN(setViewportClip, viewport.clip, viewport.hasComposerClip, viewport.rowExtra);
      }
    },
  );
  const [viewabilityConfig] = useState(() => ({ itemVisiblePercentThreshold: 1 }));

  // React to new tail messages. A new message prepends at index 0 of the
  // inverted list. MVCP holds the reader's position, so we follow the tail
  // explicitly: scroll to offset 0 for our own sends, or for an incoming message
  // when the reader is near the bottom. Use a layout effect so the released
  // boundary commits before paint; a near-tail arrival therefore cannot expose
  // the transient staged count and flash the scroll-down control for one frame.
  // Incoming messages that land while the user is farther up stay staged, so
  // nothing shifts while history is being read. An older page prepends at the
  // top, leaving the newest unchanged, so it never triggers here.
  useLayoutEffect(() => {
    if (messages.length === 0) {
      prevNewestRef.current = null;
      return;
    }
    const newest = messages[messages.length - 1];
    const prev = prevNewestRef.current;
    const cursor = { id: newest.id, orderAt: newest.orderAt };
    prevNewestRef.current = cursor;
    // Anchored mode renders the whole window and never stages — growing it via
    // loadNewer must not be mistaken for a tail arrival or trigger an auto-scroll.
    if (anchored) return;
    if (!prev) {
      setReleasedNewest(cursor); // first load: show the whole window
      return;
    }
    if (!isMessageOrderNewer(cursor, prev)) return;

    const fromSelf = isMessageFromSelf(newest, selfPubkey, proximity);
    if (fromSelf || nearTailRef.current) {
      scrollControlRef.current?.suppressForAutoScroll();
      // MVCP preserves the visible row but no longer owns auto-following. Arm an
      // instant correction at the exact tail, or an animated one within the
      // near-tail band, after the released row joins the native list.
      pendingTailScrollAfterReleaseRef.current = messageTailScrollMode({
        fromSelf,
        nearTail: nearTailRef.current,
        atBottom: atBottomRef.current,
      });
      setReleasedNewest(cursor);
    }
    // else: scrolled up + incoming → leave staged (boundary frozen).
  }, [messages, selfPubkey, proximity, anchored]);

  // Returning from an anchored (jumped-to) window to the live tail — the "jump to
  // latest" button calls `onJumpToTail`, which drops the anchor and reloads a
  // fresh tail window (never paging forward through everything in between). The
  // reload is async, so once the anchor is gone we pin to the newest (offset 0)
  // without animation across the swap — a couple of nudges to catch the tail's
  // layout — rather than animating a long scroll over the stale anchored content.
  const previousTailJumpRef = useRef(tailJumpVersion);
  useEffect(() => {
    if (previousTailJumpRef.current === tailJumpVersion) return;
    previousTailJumpRef.current = tailJumpVersion;
    cancelMessagePositioning();
    setLocalFocus(null); // a far-reply focus (if any) ends when we return to tail
    setReleasedNewest(null); // show the whole fresh tail
    const requestId = navigationSequenceRef.current;
    const toBottom = () => {
      if (requestId !== navigationSequenceRef.current || !listRef.current) return;
      listRef.current.scrollToOffset({ offset: 0, animated: false });
      // A replacement list can already be at zero and emit no scroll event.
      // Commit its known position instead of retaining the old window's flags.
      userScrollInProgressRef.current = false;
      scrollMetricsRef.current.offsetY = 0;
      updateTailPosition(0);
    };
    const raf = requestAnimationFrame(toBottom);
    const timers = [80, 240].map((ms) => setTimeout(toBottom, ms));
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
    };
  }, [cancelMessagePositioning, tailJumpVersion, updateTailPosition]);

  // Follow only explicit sends/retries from this mounted page. Watching the
  // pending store itself is incorrect: route params/store subscriptions can
  // populate one frame after mount, making existing items look newly sent and
  // producing a visible entry scroll.
  const previousPendingTailVersionRef = useRef(pendingTailVersion);
  useLayoutEffect(() => {
    if (pendingTailVersion === previousPendingTailVersionRef.current) return;
    previousPendingTailVersionRef.current = pendingTailVersion;
    scrollControlRef.current?.suppressForAutoScroll();
    requestAnimationFrame(() =>
      listRef.current?.scrollToOffset({ offset: 0, animated: true }),
    );
  }, [pendingTailVersion]);

  // A failed attachment grows to reveal Discard / Retry (the attachment itself
  // opens its error details). If the reader was already at the live tail, re-pin
  // after layout so that new action row pushes the bubble upward instead of
  // extending behind the composer.
  // Never steal the viewport while the reader is browsing older messages.
  const previousPendingFailureVersionRef = useRef(pendingFailureVersion);
  useEffect(() => {
    if (pendingFailureVersion === previousPendingFailureVersionRef.current)
      return;
    previousPendingFailureVersionRef.current = pendingFailureVersion;
    if (!atBottomRef.current) return;

    const toBottom = (animated: boolean) =>
      listRef.current?.scrollToOffset({ offset: 0, animated });
    const raf = requestAnimationFrame(() => toBottom(true));
    const timer = setTimeout(() => toBottom(false), 120);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [pendingFailureVersion]);
  const messageById = messageWindow;
  const listItemCache = listCaches.rows;

  // A reply target may sit outside the loaded window: fall back to the
  // separately-fetched `referencedById`. Returns null only when the target
  // isn't in the local DB at all (we never received it).
  const resolveTarget = useCallback(
    (id: string): MessageRow | null => messageById.get(id) ?? referencedById[id] ?? null,
    [messageById, referencedById],
  );

  const { removing, finish: finishRemoval } = useRemovingMessages({
    scope: windowScope,
    deletedIds: deletedMessageIds,
    reduceMotion: reducedMotion || !liveDataEnabled,
    defer: deferRemovalAnimations,
    visibleRows: () => viewableItemsRef.current.flatMap(({ item, key, isViewable }) => {
      if (!isViewable || item.kind !== 'message' || item.message.disappearAfterSeconds != null) return [];
      const frame = cellFrames.get(key);
      return frame && !isFrameInViewport(frame) ? [] : [item.message];
    }),
  });
  const removalWindow = useMemo(() => {
    if (removing.size) {
      return listCaches.removals.read(includeRemovingMessages(messages, displayedCount, removing));
    }
    // Drop the transient index as soon as there are no preview rows left.
    listCaches.removals.read(EMPTY_REMOVAL_WINDOW);
    return null;
  }, [displayedCount, listCaches, messages, removing]);
  const data = useTimelineData(
    removalWindow ?? messageWindow, removalWindow?.rows.length ?? displayedCount,
    pendingAttachments, bubbleRenderItemsById, oldestBoundaryCreatedAt, boundaryIsSelf, listItemCache,
  );
  const dataRef = useRef(data);
  const dataIndexById = data;
  const dataIndexByIdRef = useRef(dataIndexById);
  useLayoutEffect(() => {
    dataRef.current = data;
    dataIndexByIdRef.current = data;
  }, [data]);

  // A direct search/gallery jump waits for its bounded window and target row
  // before mounting the list. The expiry above is the safety net for missing
  // targets or failed loads.
  const focusIndex =
    activeFocusId != null ? (dataIndexById.get(activeFocusId) ?? null) : null;
  const waitingForFocus =
    activeFocusId != null &&
    (focusIndex == null || !windowLoaded) &&
    !focusExpired;

  useElectronHistoryPagination({
    listRef,
    mounted: !waitingForFocus,
    windowKey: listWindowKey,
    onUserInput: () => scrollControlRef.current?.beginUserScroll(),
    onHistoryEdge: () => {
      continuousHistoryPagingRef.current = true;
      requestOlderFromScroll();
    },
  });

  const scrollToMeasuredMessage = useCallback((id: string, viewPosition: number, animated: boolean): boolean => {
    if (!IS_ELECTRON) return false;
    const measured = measureMessageScrollOffset(
      listRef.current?.getScrollableNode(), id, viewPosition, topInset, bottomInset + (composerRowExtra?.get() ?? 0),
    );
    if (!measured) return false;
    listRef.current?.scrollToOffset({ offset: measured.offset, animated });
    return true;
  }, [topInset, bottomInset, composerRowExtra]);

  /** Centre an item after the bounded focus window has committed, then correct
   * once more after variable-height rows have settled under the cover. */
  const snapToCentre = useCallback((id: string, animatedFirst: boolean): (() => void) => {
    const request = { id, requestId: navigationSequenceRef.current, viewPosition: 0.5, retries: 0 };
    scrollTargetRef.current = request;
    const snap = (animated: boolean) => {
      if (scrollTargetRef.current !== request || request.requestId !== navigationSequenceRef.current) return;
      const i = dataIndexByIdRef.current.get(id);
      if (i != null && !scrollToMeasuredMessage(id, 0.5, animated))
        scrollToMessageIndex(id, i, 0.5, animated);
    };
    const raf = requestAnimationFrame(() => snap(animatedFirst));
    const timer = setTimeout(() => snap(false), 220);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [scrollToMeasuredMessage, scrollToMessageIndex]);

  const firstUnreadId = showUnreadDivider ? firstUnreadMessageId : null;
  unreadMessageKey.current = firstUnreadId == null ? null : `m:${firstUnreadId}`;
  const recordUnreadDivider = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    if (!firstUnreadId) return;
    const key = `m:${firstUnreadId}`;
    if (unreadMessageKey.current !== key) return;
    unreadDividerFrame.current = { key, layout };
    if (composerClipped.current) refreshVisibleMessageChrome();
  }, [firstUnreadId, refreshVisibleMessageChrome]);
  const unreadTargetLoaded =
    firstUnreadId != null && dataIndexById.has(firstUnreadId);
  const loadedUnreadCount = useMemo(() => {
    if (unreadBoundaryOrderAt == null) return 0;
    const boundaryId = unreadBoundaryId ?? '';
    let count = 0;
    for (let i = messages.length - 1; i >= 0; i--) {
      const message = messages[i];
      const unread =
        message.orderAt > unreadBoundaryOrderAt ||
        (boundaryId !== '' &&
          message.orderAt === unreadBoundaryOrderAt &&
          message.id < boundaryId);
      if (!unread) break;
      count += 1;
    }
    return count;
  }, [messages, unreadBoundaryOrderAt, unreadBoundaryId]);

  // Paint the first page immediately, then grow the tail window quietly until
  // the exact divider row is present. `unreadCount` is capped by the service, so
  // this background work remains bounded; a larger unread tail uses the direct
  // anchor fallback in `scrollToUnread` instead of loading unbounded history.
  useEffect(() => {
    if (
      !tailMode ||
      !showUnreadDivider ||
      firstUnreadId == null ||
      unreadTargetLoaded ||
      !hasMore ||
      loadedUnreadCount >= unreadCount
    ) {
      return;
    }
    onLoadOlder();
  }, [
    tailMode,
    showUnreadDivider,
    firstUnreadId,
    unreadTargetLoaded,
    hasMore,
    loadedUnreadCount,
    unreadCount,
    onLoadOlder,
  ]);
  // Live mirror of its row index for the stable viewability callback (same
  // pattern as `dataRef`). Null → no target; the jump button is gated on
  // `firstUnreadId` at render, so a stale `unreadDir` can't surface it.
  const firstUnreadIndexRef = useRef<number | null>(null);
  firstUnreadIndexRef.current =
    firstUnreadId != null ? (dataIndexById.get(firstUnreadId) ?? null) : null;

  /** Jump to where the user left off, landing the unread divider about a fifth
   * down from the top so the first unread message and everything after it reads
   * downward. Inversion flips viewPosition, so a fifth from the top is 0.8. */
  function scrollToUnread() {
    if (firstUnreadId == null || firstUnreadOrderAt == null) return;
    cancelMessagePositioning();
    focusHandledRef.current = activeFocusRequest;
    setReady(true);
    const idx = dataIndexById.get(firstUnreadId);
    if (idx == null) {
      setLocalFocus({ id: firstUnreadId, sourceFocusRequest: externalFocusRequest, requestId: navigationSequenceRef.current });
      onFocusAnchor({ id: firstUnreadId, orderAt: firstUnreadOrderAt });
      return;
    }
    scrollTargetRef.current = { id: firstUnreadId, requestId: navigationSequenceRef.current, viewPosition: 0.8, retries: 0 };
    if (scrollToMeasuredMessage(firstUnreadId, 0.8, !reducedMotion)) return;
    scrollToMessageIndex(firstUnreadId, idx, 0.8, true);
  }
  const unreadAbove =
    !anchored &&
    firstUnreadId != null &&
    (!unreadTargetLoaded || unreadDir === 'above');
  const unreadBelow =
    !anchored && unreadDir === 'below' && firstUnreadId != null;

  const showUnreadAction = unreadAbove || unreadBelow;

  /** Animate within a bounded span of the loaded list; never query visibility
   * or load intervening pages to decide whether a target can scroll smoothly. */
  const scrollToMessage = useCallback((id: string, retainedTarget?: MessageRow, source?: { kind: 'message' | 'pending'; id: string }) => {
    cancelMessagePositioning();
    const index = dataIndexById.get(id);
    // Bubble taps provide their source identity. Composer navigation starts
    // from the newest loaded edge, without depending on viewability callbacks.
    const sourceIndex = source == null ? 0
      : source.kind === 'pending' ? dataIndexById.pendingIndex(source.id)
        : dataIndexById.get(source.id);
    const distance = index != null && sourceIndex != null
      ? Math.abs(index - sourceIndex)
      : null;
    if (index != null && distance != null && distance <= MAX_SMOOTH_REPLY_DISTANCE) {
      focusHandledRef.current = activeFocusRequest;
      setReady(true);
      scrollTargetRef.current = { id, requestId: navigationSequenceRef.current, viewPosition: 0.5, retries: 0 };
      if (!scrollToMeasuredMessage(id, 0.5, !reducedMotion)) {
        scrollToMessageIndex(id, index, 0.5, !reducedMotion);
      }
      flash(id);
      return;
    }
    const target = resolveTarget(id) ?? retainedTarget;
    if (!target) return;
    setLocalFocus({ id, sourceFocusRequest: externalFocusRequest, requestId: navigationSequenceRef.current });
    onFocusAnchor({ id, orderAt: target.orderAt });
  }, [activeFocusRequest, cancelMessagePositioning, dataIndexById, externalFocusRequest, flash, onFocusAnchor, reducedMotion, resolveTarget, scrollToMeasuredMessage, scrollToMessageIndex, setReady, setLocalFocus]);

  useImperativeHandle(ref, () => ({
    scrollToMessage(message) {
      scrollToMessage(message.id, message);
    },
  }), [scrollToMessage]);

  // A jump target (search / gallery open, or a far reply): the window loads
  // centred on it, then the target flashes only once the positioning cover lifts.
  // Once per request, so growing the window afterwards does not re-flash. The
  // handled guard is committed with the reveal; cancelling the timer can retry.
  useEffect(() => {
    if (!activeFocusId) {
      focusHandledRef.current = null;
      return;
    }
    if (focusHandledRef.current === activeFocusRequest) return;
    // Position only once the window is fully loaded and mounted (otherwise the
    // list ref is null / the index isn't final). The whole small window is
    // rendered by now, so `scrollToIndex` is exact.
    if (!windowLoaded) return;
    if (dataIndexById.get(activeFocusId) == null) return;
    const id = activeFocusId;
    const cancel = snapToCentre(id, false);
    // Reveal *after* the final re-snap, so the brief settle while media bubbles
    // measure their real height stays hidden under the cover (no visible jump).
    // Arm the flash in this same commit so loading and hidden positioning consume
    // none of its visible hold/fade duration.
    const revealT = setTimeout(() => {
      focusHandledRef.current = activeFocusRequest;
      setReady(true);
      flash(id);
    }, 280);
    const cleanup = () => {
      cancel();
      clearTimeout(revealT);
    };
    cancelFocusPositioningRef.current = cleanup;
    return () => {
      cleanup();
      if (cancelFocusPositioningRef.current === cleanup) cancelFocusPositioningRef.current = null;
    };
  }, [activeFocusId, activeFocusRequest, dataIndexById, flash, snapToCentre, windowLoaded]);

  const repliedSenderPubkeys = useMemo(() => {
    const set = new Set<string>();
    for (const m of messages) {
      if (group) set.add(m.senderPubkey);
      if (m.replyToId) {
        const target =
          referencedById[m.replyToId] ?? messageById.get(m.replyToId);
        if (target) set.add(target.senderPubkey);
      }
    }
    for (const pending of pendingAttachments) {
      if (!pending.replyToId) continue;
      const target =
        referencedById[pending.replyToId] ?? messageById.get(pending.replyToId);
      if (target) set.add(target.senderPubkey);
    }
    return Array.from(set);
  }, [group, messages, messageById, referencedById, pendingAttachments]);

  const profileMap = useProfilesMap(repliedSenderPubkeys, liveDataEnabled);

  // Private petnames (local nicknames) win over the published name in reply
  // previews too — same rule as the chat header and lists.
  const contactsByPubkey = useContactsMap(
    accountPubkey,
    repliedSenderPubkeys,
    liveDataEnabled,
  );
  const petnameByPubkey = useMemo(() => {
    const m: Record<string, string> = {};
    for (const [pubkey, contact] of Object.entries(contactsByPubkey)) {
      if (contact.petname) m[pubkey] = contact.petname;
    }
    return m;
  }, [contactsByPubkey]);
  const replySenderName = useCallback((
    senderPubkey: string,
    profile?: { displayName?: string | null; name?: string | null } | null,
  ) => {
    if (proximity) {
      return senderPubkey !== conversationKey
        ? t('common.you')
        : peerDisplayName || resolveDisplayName(senderPubkey);
    }
    return resolveDisplayName(senderPubkey, {
      petname: petnameByPubkey[senderPubkey],
      displayName: profile?.displayName,
      name: profile?.name,
    });
  }, [conversationKey, peerDisplayName, petnameByPubkey, proximity, t]);
  // Bubble memo comparators intentionally ignore callback identities. Every
  // retained row handler must dispatch through this committed action snapshot,
  // including navigation, so it never closes over an obsolete message window.
  const rowActionsRef = useRef({
    scrollToMessage,
    onSwipeReply,
    onLongPress,
    onLongPressPending,
    onTapReaction,
    onShowDelivery,
    onStopPending,
    onRetryPending,
    onCancelPending,
    onToggleSelect,
    tailMode,
  });
  useLayoutEffect(() => {
    rowActionsRef.current = {
      scrollToMessage,
      onSwipeReply,
      onLongPress,
      onLongPressPending,
      onTapReaction,
      onShowDelivery,
      onStopPending,
      onRetryPending,
      onCancelPending,
      onToggleSelect,
      tailMode,
    };
  }, [
    onSwipeReply, onLongPress, onLongPressPending, onTapReaction,
    onShowDelivery, onStopPending, onRetryPending, onCancelPending,
    onToggleSelect, tailMode, scrollToMessage,
  ]);

  const canSwipeReply = onSwipeReply != null;
  const canShowDelivery = onShowDelivery != null;
  const openGroupMemberProfile = useCallback((pubkey: string) => {
    router.push(`/profile/${encodeURIComponent(pubkey)}`);
  }, []);
  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<ListItem>) => {
      const older = item.older;
      if (item.kind === 'pending') {
        // Pending attachments are always our own. Match MessageBubble's
        // sender-run spacing: tight after another own row, wider after a peer.
        const olderIsSelf =
          older?.kind === 'pending' ||
          (older?.kind === 'message' &&
            isMessageFromSelf(older.message, selfPubkey, proximity));
        const replyId = item.pending.replyToId;
        const target = replyId ? resolveTarget(replyId) : null;
        const replyDeleted = !!replyId && (deletedMessageIds?.has(replyId) || target?.deleted);
        const profile = target ? profileMap[target.senderPubkey] : null;
        const replyPreview: MessageBubbleReplyPreview | null = target
          ? {
              senderPubkey: target.senderPubkey,
              senderDisplayName: replySenderName(
                target.senderPubkey,
                profile,
              ),
              contentPreview:
                replyDeleted ? t('chat.message_delete.deleted') : target.disappearAfterSeconds != null
                  ? t('chat.disappearing.title') : target.kind === 15
                  ? attachmentLabel(target.tags, attachmentLabels)
                  : target.content,
            }
          : replyId
            ? {
                senderPubkey: '',
                senderDisplayName: null,
                contentPreview: replyDeleted ? t('chat.message_delete.deleted') : '…',
              }
            : null;
        const dateLabel = startsLoadedTimelineDay(
          item,
          older ?? undefined,
          item.boundaryCreatedAt,
        )
          ? formatDateSeparator(timelineItemCreatedAt(item), dateTimeFormatPreferences)
          : null;
        return (
          <>
            <PendingAttachmentBubble
              pending={item.pending}
              onStop={(id) => rowActionsRef.current.onStopPending(id)}
              onRetry={(id) => rowActionsRef.current.onRetryPending(id)}
              onCancel={(id) => {
                pinTailAfterPendingRemovalRef.current =
                  rowActionsRef.current.tailMode && atBottomRef.current;
                rowActionsRef.current.onCancelPending(id);
              }}
              groupStart={startsLoadedSenderGroup(
                true,
                older ? olderIsSelf : item.boundaryIsSelf,
              )}
              separatorAbove={dateLabel != null}
              replyTo={replyPreview}
              onPressReply={
                replyId ? () => rowActionsRef.current.scrollToMessage(replyId, undefined, { kind: 'pending', id: item.pending.tempId }) : undefined
              }
              onLongPress={
                item.pending.status === 'failed' && !selectionMode
                  ? (rect) =>
                      rowActionsRef.current.onLongPressPending(item.pending, rect, {
                        content: '',
                        isSelf: true,
                        createdAt: item.pending.startedAt ?? 0,
                        renderBody: (
                          <PendingAttachmentBubble
                            pending={item.pending}
                            onStop={() => {}}
                            onRetry={() => {}}
                            onCancel={() => {}}
                            replyTo={replyPreview}
                            layout={rect.layout}
                            lifted
                          />
                        ),
                      })
                  : undefined
              }
            />
            {dateLabel ? <DateSeparator label={dateLabel} /> : null}
          </>
        );
      }
      const msg = item.message;
      const preparedRow = item.prepared;
      const olderMessageId =
        older?.kind === 'message' ? older.message.id : null;
      const preparedNeighboursMatch =
        preparedRow != null &&
        ((older?.kind === 'message' && preparedRow.olderMessageId === olderMessageId) ||
          (!older && preparedRow.olderMessageId == null));

      // When the older neighbour is on a different day (or the loaded boundary
      // is), this message starts a new day and gets a separator above it.
      const showDate = !older
        ? startsLoadedTimelineDay(item, undefined, item.boundaryCreatedAt)
        : preparedNeighboursMatch
          ? preparedRow.showDate
          : startsTimelineDay(item, older);
      const dateLabel = showDate
        ? formatDateSeparator(msg.createdAt, dateTimeFormatPreferences)
        : null;
      // The unread divider sits above the first message past the watermark.
      const showUnread = msg.id === firstUnreadId;
      const separatorAbove = showUnread || showDate;
      const parsedAction = group ? parseGroupAction(msg.tags) : { status: 'none' as const };
      const systemAction = parsedAction.status === 'valid';
      if (systemAction) {
        const persistedDelivery = deliveriesByMessageId[msg.id] ??
          (msg.deliveryStatus
            ? { rumorId: msg.id, phase: msg.deliveryStatus, copies: [] }
            : null);
        return (
          <>
            <GroupSystemMessage
              accountPubkey={accountPubkey}
              senderPubkey={msg.senderPubkey}
              tags={msg.tags}
              delivery={persistedDelivery}
              onShowDetail={
                canShowDelivery
                  ? () => rowActionsRef.current.onShowDelivery?.(msg.id)
                  : undefined
              }
            />
            {showUnread ? (
              <UnreadDivider
                label={t('chat.unread_divider')}
                onLayout={hasTranslatedViewport ? recordUnreadDivider : undefined}
                viewRef={measureInlineUnread ? inlineUnreadDivider : undefined}
              />
            ) : null}
            {dateLabel ? <DateSeparator label={dateLabel} /> : null}
          </>
        );
      }

      let replyPreview: MessageBubbleReplyPreview | null = null;
      const replyDeleted = msg.replyToId != null && deletedMessageIds?.has(msg.replyToId);
      if (msg.replyToId) {
        const target =
          preparedRow?.replyTarget ?? resolveTarget(msg.replyToId);
        if (target) {
          const profile = profileMap[target.senderPubkey];
          replyPreview = {
            senderPubkey: target.senderPubkey,
            senderDisplayName: replySenderName(
              target.senderPubkey,
              profile,
            ),
            contentPreview:
              replyDeleted || target.deleted
                ? t('chat.message_delete.deleted')
                : target.disappearAfterSeconds != null
                ? t('chat.disappearing.title')
                : target.kind === 15
                ? attachmentLabel(target.tags, attachmentLabels)
                : target.content,
          };
        } else {
          // Not in the window and not in the local DB — we never received it.
          replyPreview = {
            senderPubkey: '',
            senderDisplayName: null,
            contentPreview: replyDeleted ? t('chat.message_delete.deleted') : '…',
          };
        }
      }

      const reactions =
        preparedRow?.reactions ?? reactionsByMessageId[msg.id] ?? [];
      const presentation =
        preparedRow?.presentation ??
        presentationsByMessageId[msg.id] ??
        prepareMessagePresentation({
          messageId: msg.id,
          disappearing: msg.disappearAfterSeconds != null,
          kind: msg.kind,
          content: msg.content,
          tags: msg.tags,
        });
      const attachment = presentation.attachment;
      const isSelf = isMessageFromSelf(msg, selfPubkey, proximity);
      const persistedDelivery = deliveriesByMessageId[msg.id] ??
        (msg.deliveryStatus
          ? {
              rumorId: msg.id,
              phase: msg.deliveryStatus,
              copies: [],
            }
          : null);
      // Starts a new sender run (wider top gap) when the older neighbour is from
      // a different sender — in a 1:1
      // thread that's exactly each self ↔ other switch. Consecutive same-sender
      // messages stay tight.
      const olderIsSelf =
        older?.kind === 'pending' ||
        (older?.kind === 'message' &&
          isMessageFromSelf(older.message, selfPubkey, proximity));
      const olderAction =
        group && older?.kind === 'message'
          ? parseGroupAction(older.message.tags)
          : { status: 'none' as const };
      const olderIsSystem = olderAction.status === 'valid';
      const olderSenderChanged =
        group &&
        older?.kind === 'message' &&
        older.message.senderPubkey !== msg.senderPubkey;
      const boundarySenderChanged =
        group &&
        !older &&
        oldestBoundary != null &&
        oldestBoundary.senderPubkey !== msg.senderPubkey;
      const groupStart = !older
        ? boundarySenderChanged || startsLoadedSenderGroup(isSelf, item.boundaryIsSelf)
        : preparedNeighboursMatch
        ? showDate || showUnread || olderIsSystem || olderSenderChanged || preparedRow.groupStart
        : !older || showDate || showUnread || olderIsSystem || olderSenderChanged || isSelf !== olderIsSelf;
      const newer = item.newer;
      const newerAction =
        group && newer?.kind === 'message'
          ? parseGroupAction(newer.message.tags)
          : { status: 'none' as const };
      const newerIsSystem = newerAction.status === 'valid';
      const groupRunEnd =
        !newer ||
        newer.kind !== 'message' ||
        newerIsSystem ||
        isDifferentDay(newer.message.createdAt, msg.createdAt) ||
        newer.message.id === firstUnreadId ||
        newer.message.senderPubkey !== msg.senderPubkey;
      const senderProfile = group ? profileMap[msg.senderPubkey] : null;
      const groupSenderName = group && !isSelf
        ? replySenderName(msg.senderPubkey, senderProfile)
        : null;
      const attachmentSender = attachment ? msg.senderPubkey : undefined;

      const bubble = (
        <MessageBubble
          content={msg.content}
          tags={msg.tags}
          isSelf={isSelf}
          createdAt={msg.createdAt}
          orderAt={msg.orderAt}
          rumorId={msg.id}
          onBodyFrame={onDisappearingMessagesVisible && !group && !proximity && msg.disappearAfterSeconds != null &&
            msg.expiresAt == null && msg.senderPubkey !== accountPubkey && !msg.deleted
            ? recordDisappearingFrame : undefined}
          persistedDelivery={persistedDelivery}
          replyTo={replyPreview}
          reactions={reactions}
          attachment={attachment}
          attachmentSenderPubkey={attachmentSender}
          presentation={presentation}
          interactive={interactive}
          conversationKey={msg.conversationKey}
          proximity={proximity}
          remoteContentMode={remoteContentMode}
          // While selecting, disable swipe/long-press so a tap toggles instead.
          onSwipeReply={
            selectionMode || !canSwipeReply
              ? undefined
              : () => rowActionsRef.current.onSwipeReply?.(msg)
          }
          onLongPress={
            selectionMode
              ? undefined
              : (rect) =>
                  rowActionsRef.current.onLongPress(msg, rect, {
                    content: msg.content,
                    tags: msg.tags,
                    isSelf,
                    createdAt: msg.createdAt,
                    rumorId: msg.id,
                    persistedDelivery,
                    replyTo: replyPreview,
                    attachment,
                    attachmentSenderPubkey: attachmentSender,
                    remoteContentMode,
                    reactions,
                  })
          }
          onShowDelivery={
            canShowDelivery ? () => rowActionsRef.current.onShowDelivery?.(msg.id) : undefined
          }
          onPressReply={
            msg.replyToId && !replyDeleted && !resolveTarget(msg.replyToId)?.deleted
              ? () => rowActionsRef.current.scrollToMessage(msg.replyToId!, undefined, { kind: 'message', id: msg.id })
              : undefined
          }
          highlighted={flashTarget?.id === msg.id}
          highlightTick={
            flashTarget?.id === msg.id ? flashTarget.tick : 0
          }
          groupStart={groupStart}
          groupSenderPubkey={group && !isSelf ? msg.senderPubkey : undefined}
          groupSenderName={groupSenderName}
          groupSenderPicture={senderProfile?.picture}
          showGroupSenderName={group && !isSelf && groupStart}
          showGroupSenderAvatar={group && !isSelf && groupRunEnd}
          onGroupSenderPress={
            group
              ? () => openGroupMemberProfile(msg.senderPubkey)
              : undefined
          }
          separatorAbove={separatorAbove}
          onTapReaction={(r) => rowActionsRef.current.onTapReaction(msg, r)}
          selectionMode={selectionMode}
          selectionShiftStyle={selectionShiftStyle}
          selected={selectedIds?.has(msg.id) ?? false}
          onToggleSelect={() => rowActionsRef.current.onToggleSelect?.(msg.id)}
        />
      );
      const content = (
        <>
          <MessageSendBubble id={msg.id} atTail={index === 0} topGap={messageBubbleTopGap(groupStart, separatorAbove)}>
            {bubble}
          </MessageSendBubble>
          {showUnread ? (
            <UnreadDivider
              label={t('chat.unread_divider')}
              onLayout={hasTranslatedViewport ? recordUnreadDivider : undefined}
              viewRef={measureInlineUnread ? inlineUnreadDivider : undefined}
            />
          ) : null}
          {dateLabel ? (
            <DateSeparator
              label={dateLabel}
              cellKey={hasTranslatedViewport ? `m:${msg.id}` : undefined}
              onFrame={hasTranslatedViewport ? recordInlineDate : undefined}
            />
          ) : null}
        </>
      );
      return removing.has(msg.id) ? (
        <RemovingMessageRow id={msg.id} play={!deferRemovalAnimations} onFinished={finishRemoval}>
          {content}
        </RemovingMessageRow>
      ) : content;
    },
    // Date formatters read the preference snapshot outside React; invalidate visible cells on changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      deletedMessageIds, deferRemovalAnimations, finishRemoval, removing,
      accountPubkey, attachmentLabels, canShowDelivery, canSwipeReply, onDisappearingMessagesVisible, recordDisappearingFrame,
      conversationKey, group, openGroupMemberProfile,
      oldestBoundary, dateTimeFormatPreferences,
      deliveriesByMessageId, firstUnreadId, flashTarget, hasTranslatedViewport, interactive, measureInlineUnread, recordInlineDate, recordUnreadDivider,
      presentationsByMessageId, profileMap,
      proximity, reactionsByMessageId, remoteContentMode, replySenderName,
      resolveTarget, selectedIds, selectionMode,
      selectionShiftStyle, selfPubkey, t,
    ],
  );
  const historyIndicator = (
    <View style={{ height: topInset, justifyContent: 'center' }}>
      {loadingOlder ? <ActivityIndicator color={c.textMuted} /> : null}
    </View>
  );
  const tailClearance = (
    <View style={{ height: bottomInset + messageTailPadding, justifyContent: 'center' }}>
      {loadingNewer ? <ActivityIndicator color={c.textMuted} /> : null}
    </View>
  );
  const timeline = waitingForFocus ? null : (
    <FlatList
      key={listWindowKey}
      ref={TimelineTouchView ? attachTimelineList : listRef}
      data={data}
      style={{
        opacity: pendingInitialPosition.ready ? 1 : 0,
        pointerEvents: pendingInitialPosition.ready ? 'auto' : 'none',
      }}
      accessibilityElementsHidden={!pendingInitialPosition.ready}
      importantForAccessibility={
        pendingInitialPosition.ready ? 'auto' : 'no-hide-descendants'
      }
      onContentSizeChange={handleContentSizeChange}
      onLayout={(event) => {
        const viewportHeight = event.nativeEvent.layout.height;
        scrollMetricsRef.current.viewportHeight = viewportHeight;
        if (disappearingFrames.current.size) visibleObserver.current();
        if (imageVisibility?.isActive()) refreshImageVisibility();
        const { contentHeight } = scrollMetricsRef.current;
        if (contentHeight > 0 && contentHeight <= viewportHeight) {
          requestOlderFromScroll(true);
        }
      }}
      inverted
      maintainVisibleContentPosition={
        shouldMaintainVisibleMessagePosition({
          anchored: anchored || (removing.size > 0 && !atBottomRef.current),
          initialPositionReady: pendingInitialPosition.ready,
        })
          ? ANCHORED_VISIBLE_POSITION
          : undefined
      }
      initialNumToRender={activeFocusId != null ? 60 : MESSAGES_PAGE_SIZE}
      maxToRenderPerBatch={activeFocusId != null ? 60 : MESSAGES_PAGE_SIZE}
      updateCellsBatchingPeriod={
        activeFocusId != null ? 0 : MESSAGE_CELL_RENDER_BATCH_PERIOD_MS
      }
      // Retain FlatList's full two-sided Android fling buffer. Database pages
      // are exposed incrementally, while FlatList owns view virtualization;
      // reducing this window causes visible blanks on fast flings.
      windowSize={21}
      // Android clipping and inverted transforms can detach visible cells.
      // Virtualization still unmounts rows outside the render window.
      removeClippedSubviews={false}
      onTouchCancel={imageVisibility && !TimelineTouchView ? handleTouchCancel : undefined}
      onScrollBeginDrag={handleScrollBeginDrag}
      onScrollEndDrag={(event) => handleScrollSettled(event, true)}
      onMomentumScrollBegin={handleMomentumScrollBegin}
      onMomentumScrollEnd={(event) => handleScrollSettled(event, false)}
      onScroll={(e) => {
        const y = e.nativeEvent.contentOffset.y;
        const moved = y !== scrollMetricsRef.current.offsetY;
        const viewportResized = e.nativeEvent.layoutMeasurement.height !== scrollMetricsRef.current.viewportHeight;
        const movingOlder = updateScrollPosition(e.nativeEvent);
        if (disappearingFrames.current.size && (moved || viewportResized)) visibleObserver.current();
        if (moved && composerClipped.current) refreshVisibleMessageChrome();
        if (moved && userScrollInProgressRef.current) {
          clearanceOnlyResize.current = false;
          if (ready && deferredNewerEdge.current) {
            if (y > e.nativeEvent.layoutMeasurement.height) {
              deferredNewerEdge.current = false;
            } else if (!movingOlder) {
              replayDeferredNewerEdge();
            }
          }
        }
        if (imageVisibility) {
          if (dragInProgressRef.current && moved) {
            imageVisibility.setActive(false);
            resumeMediaAfterIdle(DRAG_IDLE_DELAY_MS);
          } else if (imageVisibility.isActive()) {
            refreshImageVisibility();
          }
        }
        if (movingOlder && userScrollInProgressRef.current &&
            isNearMessageHistoryEdge({
              offsetY: y,
              contentHeight: e.nativeEvent.contentSize.height,
              viewportHeight: e.nativeEvent.layoutMeasurement.height,
            })) {
          requestOlderFromScroll();
        }
        const atBottom = y < 24;
        // Cross the React boundary only when the floating-date visibility
        // changes. Gesture-end callbacks arm the idle fade once per scroll.
        if (atBottom) {
          clearFloatingActive();
        } else if (!floatingActiveRef.current) {
          activateFloatingDate(!userScrollInProgressRef.current);
        }
      }}
      // Timed messages can cross the threshold entirely between 64ms samples.
      scrollEventThrottle={sampleTimedScroll && liveDataEnabled ? 16 : 64}
      onViewableItemsChanged={handleViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      keyExtractor={(item) =>
        item.kind === 'message'
          ? `m:${item.message.id}`
          : `p:${item.pending.tempId}`
      }
      renderItem={renderItem}
      CellRendererComponent={MessageListCell}
      // Inverted list end = oldest → load an older page.
      onEndReached={() => {
        if (!clearanceOnlyResize.current) requestOlderFromScroll();
      }}
      onEndReachedThreshold={MESSAGE_HISTORY_PREFETCH_VIEWPORTS}
      // Inverted list start = newest → in an anchored window page forward;
      // in tail mode
      // reveal whatever was staged while the user read up. Also gated on `ready`:
      // a jump-open mounts at the bottom, so this would otherwise fire instantly
      // and `loadNewer` would move the target mid-positioning (the cause of jumps
      // landing near, but not on, the target).
      onStartReached={() => {
        if (clearanceOnlyResize.current) {
          deferredNewerEdge.current = true;
          return;
        }
        deferredNewerEdge.current = false;
        requestNewerFromScroll();
      }}
      onStartReachedThreshold={1}
      onScrollToIndexFailed={(info) => {
        const request = scrollTargetRef.current;
        if (!request || request.requestId !== navigationSequenceRef.current ||
            dataIndexByIdRef.current.get(request.id) !== info.index || request.retries >= 3) return;
        request.retries += 1;
        if (scrollRetryTimerRef.current != null) clearTimeout(scrollRetryTimerRef.current);
        // Bring an unmeasured target into the render window before retrying.
        if (info.index > info.highestMeasuredFrameIndex && info.averageItemLength > 0) {
          listRef.current?.scrollToOffset({
            offset: Math.max(0, info.averageItemLength * info.index - scrollMetricsRef.current.viewportHeight / 2),
            animated: false,
          });
        }
        scrollRetryTimerRef.current = setTimeout(() => {
          scrollRetryTimerRef.current = null;
          if (scrollTargetRef.current !== request || request.requestId !== navigationSequenceRef.current) return;
          // Resolve identity again: new rows can move the target's index.
          const index = dataIndexByIdRef.current.get(request.id);
          if (index == null) return;
          if (scrollToMeasuredMessage(request.id, request.viewPosition, false)) return;
          scrollToMessageIndex(request.id, index, request.viewPosition, false);
        }, 80);
      }}
      ListFooterComponent={settledComposerInset ? (
        <Animated.View style={[styles.historyClearance, historyClearanceStyle]}>
          {loadingOlder ? historyIndicator : null}
        </Animated.View>
      ) : historyIndicator}
      ListHeaderComponent={composerRowExtra ? (
        <>
          {tailClearance}
          <Animated.View style={tailClearanceStyle} />
        </>
      ) : tailClearance}
    />
  );

  const newestCell = data[0];
  const newestMessageId = newestCell?.kind === 'message' ? newestCell.message.id : null;
  const canAnimateSend = !reducedMotion && tailMode && atBottomRef.current &&
    pendingInitialPosition.ready && !waitingForFocus;
  useLayoutEffect(() => {
    if (!canAnimateSend && newestMessageId != null && composerSendEntrance?.current === newestMessageId) {
      composerSendEntrance.current = null;
    }
  }, [canAnimateSend, composerSendEntrance, newestMessageId]);
  const sendEntrance = canAnimateSend && newestMessageId != null && newestMessageId === composerSendEntrance?.current
    ? composerSendEntrance
    : null;
  const translatedTimeline = (
    <MessageSendLayoutContext value={sendEntrance}>
      {composerInset ? (
        <Animated.View style={[styles.timeline, timelineMotionStyle]}>{timeline}</Animated.View>
      ) : timeline}
    </MessageSendLayoutContext>
  );

  return (
    <MessageLayoutViewport
      ref={viewportRef}
      imageVisibility={imageVisibility}
      onCellFrame={hasTranslatedViewport || imageVisibility || onDisappearingMessagesVisible ? recordCellFrame : undefined}
      timedCellFramesOnly={!hasTranslatedViewport && imageVisibility == null}
    >
      {TimelineTouchView ? (
        <TimelineTouchView style={styles.timelineClip} onTouchCancelled={handleTouchCancel}>
          {translatedTimeline}
        </TimelineTouchView>
      ) : composerInset ? (
        <View style={styles.timelineClip}>{translatedTimeline}</View>
      ) : translatedTimeline}
      {/* The floating date shares the inline capsule and sits below the top chrome. */}
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: topInset + spacing.sm,
            left: 0,
            right: 0,
            alignItems: 'center',
          },
          floatingStyle,
          { pointerEvents: 'none' },
        ]}
      >
        {floatingDate ? <DatePill label={floatingDate} /> : null}
      </Animated.View>
      {/* Single bottom-right scroll control. The badge means staged messages
          that arrived while reading history; it is not the unread-divider count. */}
      <MessageScrollControl
        key={`scroll-control:${listWindowKey}`}
        ref={scrollControlRef}
        pinned={showUnreadAction || (showNewMessageIndicators && stagedCount > 0)}
        hasNewer={hasMoreNewer}
        bottomInset={bottomInset}
        composerInset={composerInset}
        composerRowExtra={composerRowExtra}
      >
        <View>
          <IconButton
            accessibilityLabel={t(
              showUnreadAction
                ? 'chat.scroll_to_unread'
                : 'chat.scroll_to_latest',
            )}
            icon={unreadAbove
              ? <ChevronUp strokeWidth={iconStrokeWidth.default} size={22} color={c.text} />
              : <ChevronDown strokeWidth={iconStrokeWidth.default} size={22} color={c.text} />}
            onPress={showUnreadAction ? scrollToUnread : scrollToBottom}
            size={uiDensity.composerActionSize}
            variant="floating"
          />
          {!showUnreadAction && showNewMessageIndicators && stagedCount > 0 ? (
            <View
              style={{
                position: 'absolute',
                top: -8,
                end: -8,
                pointerEvents: 'none',
              }}
            >
              <CountBadge count={stagedCount} tone="notification" />
            </View>
          ) : null}
        </View>
      </MessageScrollControl>
      {!ready ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: c.background,
            pointerEvents: 'none',
          }}
        />
      ) : null}
    </MessageLayoutViewport>
  );
}

const styles = StyleSheet.create({
  timeline: { flex: 1 },
  timelineClip: { flex: 1, overflow: 'hidden' },
  historyClearance: { justifyContent: 'flex-end' },
});

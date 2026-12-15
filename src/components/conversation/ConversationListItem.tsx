import { usePageGutter } from '@/hooks/use-header-top-inset';
import { ChatRoundDots as MessageCircleMore } from '@solar-icons/react-native/category/messages/Linear/ChatRoundDots';
import { ChatRound as MessageCircle } from '@solar-icons/react-native/category/messages/Linear/ChatRound';
import { Bell } from '@solar-icons/react-native/category/notifications/Linear/Bell';
import { BellOff as BellOffBold } from '@solar-icons/react-native/category/notifications/Bold/BellOff';
import { BellOff } from '@solar-icons/react-native/category/notifications/Linear/BellOff';
import { Pin } from '@solar-icons/react-native/category/ui/Linear/Pin';
import { TrashBinTrash as Trash2 } from '@solar-icons/react-native/category/ui/Linear/TrashBinTrash';
import {
  type ComponentProps,
  type ComponentType,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated as RNAnimated,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type TextStyle,
} from 'react-native';

import {
  InteractivePressable as Pressable,
  isInteractiveHovered,
} from '@/components/common/InteractivePressable';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { BlockedBadge } from '@/components/blocked/BlockedBadge';
import { Avatar } from '@/components/common/Avatar';
import { GroupAvatar } from '@/components/common/GroupAvatar';
import { MessagePreviewText } from '@/components/chat/MessagePreviewText';
import { AppText } from '@/components/common/AppText';
import { ContextMenu, type ContextMenuAnchor } from '@/components/common/ContextMenu';
import { CountBadge } from '@/components/common/CountBadge';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { NearbyBadge } from '@/components/common/NearbyBadge';
import { NoteToSelfAvatar } from '@/components/common/NoteToSelfAvatar';
import { SelfBadge } from '@/components/common/SelfBadge';
import {
  SwipeAction,
  SwipeActionSurface,
  SWIPE_ACTION_WIDTH,
} from '@/components/common/swipe-action';
import { useIsBlocked } from '@/hooks/use-blocked';
import { useContact, useContactResult } from '@/hooks/use-contacts';
import type { ConversationWithLast } from '@/hooks/use-conversations';
import { useElectronFileDrop } from '@/hooks/use-electron-file-drop';
import { useIsRTL } from '@/i18n/direction';
import { useProfile } from '@/hooks/use-profile';
import { useGroupPresentation } from '@/hooks/use-group-presentation';
import {
  BACK_SWIPE_GUARD,
  clearOpenSwipeable,
  closeIfOpen,
  closeOpenSwipeable,
  registerOpenSwipeable,
} from '@/lib/gestures';
import { resolveDisplayName } from '@/lib/nostr/display-name';
import { createDraftPreviewSelector } from '@/lib/chat/draft-preview';
import { parseReactionPreview, reactionPreviewText } from '@/lib/nostr/reaction-preview';
import { parseGroupAction } from '@/lib/nostr/group-messaging';
import type { ComposerFile } from '@/lib/attachments/composer-file';
import { IS_ELECTRON, IS_WEB, type DesktopContextMenuEvent } from '@/lib/platform';
import { impact } from '@/lib/haptics';
import { conversationMenuItems } from './conversation-menu-items';
import { ConversationTimestamp } from './ConversationTimestamp';
import { beginChatOpenTrace, markChatNavigation } from '@/lib/perf/chat-open';
import { useActiveAccount } from '@/stores/active-account.store';
import { useDraftsStore } from '@/stores/drafts.store';
import { useProximityStore } from '@/stores/proximity.store';
import { spacing, typography, uiDensity, useThemeColors } from '@/theme';
import { manipulationTiming } from '@/theme/motion';
import { conversationSwipeColors } from '@/theme/swipe-actions';

type Props = {
  conversationKey: string;
  counterpartyPubkey: string | null;
  conversationName: string | null;
  peerProfile?: ConversationWithLast['peerProfile'];
  peerContact?: ConversationWithLast['peerContact'];
  groupMemberPubkeys?: string[] | null;
  /** Optional in-memory picture used instead of a live profile picture. */
  conversationPicture?: string | number | null;
  lastMessagePreview: string | null;
  lastMessageTags?: string[][] | null;
  lastMessageFromSelf?: boolean;
  lastMessageSenderPubkey?: string | null;
  reactionPreviewEvent?: { content: string; tags: string[][] } | null;
  updatedAt: number | null;
  /** Current unix-minute bucket, used to refresh and calculate relative time. */
  currentMinute?: number;
  unreadCount: number;
  unreadBadgeMode?: 'count' | 'dot';
  muted: boolean;
  identityKind?: 'relay' | 'proximity';
  /** Pinned to the top of the inbox (floated off the page with a surface fill). */
  pinned?: boolean;
  /** Briefly flashes after a Chats-tab re-press jumps to this unread row. */
  highlighted?: boolean;
  /** Bumped on every flash request so repeating the same target replays it. */
  highlightTick?: number;
  /** Persistent primary-pane selection for the conversation shown beside it. */
  active?: boolean;
  /** Whether an unselected press may paint the same wash used for selection.
   * Wide layouts disable this and use their quieter dedicated hover wash. */
  showPressedFill?: boolean;
  /** Disable profile, contact, and block reads for in-memory fixture rows. */
  liveDataEnabled?: boolean;
  onPress: (
    conversationKey: string,
    identityKind: 'relay' | 'proximity',
    name: string | null,
  ) => void;
  /** Electron-only file drop routed through this conversation row. */
  onDropFiles?: (
    conversationKey: string,
    identityKind: 'relay' | 'proximity',
    name: string | null,
    files: ComposerFile[],
  ) => void;
  onToggleMute: (conversationKey: string, muted: boolean) => void;
  /** Provided only where pinning applies (the main inbox) — when omitted, the
   * pin swipe action is hidden. */
  onTogglePin?: (conversationKey: string, pinned: boolean) => void;
  /** Toggle read/unread (leading swipe). Omitted where it doesn't apply, hiding
   * the action. The direction is derived from `unreadCount`. */
  onToggleUnread?: (conversationKey: string, unreadCount: number) => void;
  onDelete: (conversationKey: string) => void;
  rowActionsEnabled?: boolean;
};

const ACTION_WIDTH = SWIPE_ACTION_WIDTH;
const SWIPE_ACTIVATION_DISTANCE = 24;
const SWIPE_VERTICAL_FAILURE_DISTANCE = 12;
const MENU_DENSITY = IS_ELECTRON ? 'pointer' : 'touch';

type DesktopPressableProps = ComponentProps<typeof Pressable> & {
  onContextMenu?: (event: DesktopContextMenuEvent) => void;
};

const DesktopPressable = Pressable as ComponentType<DesktopPressableProps>;

/** A centered icon-over-label layer that fills its parent — stacked twice in the
 * delete cell so the label can cross-fade as the cell grows. */
function DeleteFace({ label, color }: { label: string; color: string }) {
  return (
    <View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.sm,
        gap: spacing.xs,
      }}
    >
      <Trash2 size={20} color={color} />
      <AppText variant="caption" weight="medium" align="center" numberOfLines={1} style={{ color }}>
        {label}
      </AppText>
    </View>
  );
}

/**
 * Trailing (right→left) swipe actions: Mute + Delete. Delete is a two-step
 * confirm. The red button expands toward Mute and cross-fades its label.
 * The swipe slots keep their original width throughout the transition.
 */
function TrailingActions({
  confirming,
  webRTL,
  muted,
  muteLabel,
  deleteLabel,
  confirmLabel,
  onToggleMute,
  onRequestConfirm,
  onConfirmDelete,
}: {
  confirming: boolean;
  webRTL: boolean;
  muted: boolean;
  muteLabel: string;
  deleteLabel: string;
  confirmLabel: string;
  onToggleMute: () => void;
  onRequestConfirm: () => void;
  onConfirmDelete: () => void;
}) {
  const { mute, delete: removal } = conversationSwipeColors;
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withTiming(confirming ? 1 : 0, manipulationTiming);
  }, [confirming, progress]);

  const redStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [ACTION_WIDTH, ACTION_WIDTH * 2]),
  }));
  const deleteFaceStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.value }));
  const confirmFaceStyle = useAnimatedStyle(() => ({ opacity: progress.value }));

  return (
    <View style={[{ width: ACTION_WIDTH * 2, height: '100%' }, webRTL && styles.rtlContent]}>
      {/* Mute — under the expanding red, covered once confirming. */}
      <View
        style={{
          position: 'absolute',
          start: 0,
          top: 0,
          bottom: 0,
          width: ACTION_WIDTH,
          flexDirection: 'row',
        }}
      >
        <SwipeAction
          inset
          disabled={confirming}
          onPress={onToggleMute}
          icon={
            muted ? (
              <Bell size={20} color={mute.foreground} />
            ) : (
              <BellOff size={20} color={mute.foreground} />
            )
          }
          label={muteLabel}
          color={mute.foreground}
          bgRest={mute.fill}
        />
      </View>

      {/* Delete — anchored right, grows left to cover Mute on confirm. */}
      <Animated.View
        style={[
          {
            position: 'absolute',
            end: 0,
            top: 0,
            bottom: 0,
          },
          redStyle,
        ]}
      >
        <Pressable
          onPress={() => (confirming ? onConfirmDelete() : onRequestConfirm())}
          accessibilityRole="button"
          accessibilityLabel={confirming ? confirmLabel : deleteLabel}
          fallbackHoverOpacity={false}
          style={{ flex: 1 }}
        >
          {({ pressed }) => (
            <>
              <SwipeActionSurface color={removal.fill} pressed={pressed} />
              <Animated.View style={[StyleSheet.absoluteFill, deleteFaceStyle]}>
                <DeleteFace label={deleteLabel} color={removal.foreground} />
              </Animated.View>
              <Animated.View style={[StyleSheet.absoluteFill, confirmFaceStyle]}>
                <DeleteFace label={confirmLabel} color={removal.foreground} />
              </Animated.View>
            </>
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}

function ConversationListItemBase({
  conversationKey,
  counterpartyPubkey,
  conversationName,
  peerProfile,
  peerContact,
  groupMemberPubkeys,
  conversationPicture,
  lastMessagePreview,
  lastMessageTags,
  lastMessageFromSelf,
  lastMessageSenderPubkey,
  reactionPreviewEvent,
  updatedAt,
  currentMinute,
  unreadCount,
  unreadBadgeMode = 'count',
  muted,
  identityKind = 'relay',
  pinned,
  highlighted,
  highlightTick,
  active = false,
  showPressedFill = true,
  liveDataEnabled = true,
  onPress,
  onDropFiles,
  onToggleMute,
  onTogglePin,
  onToggleUnread,
  onDelete,
  rowActionsEnabled = true,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const isRTL = useIsRTL();
  const gutter = usePageGutter(uiDensity.conversationRowHorizontalPadding);
  const webRTL = IS_WEB && isRTL;
  const swipeActionsKey = [
    isRTL ? 'rtl' : 'ltr',
    onToggleUnread ? 'unread' : 'no-unread',
    onTogglePin ? 'pin' : 'no-pin',
    rowActionsEnabled ? 'trailing' : 'no-trailing',
  ].join(':');
  const [swipe, setSwipe] = useState({
    key: swipeActionsKey,
    active: false,
    confirming: false,
    revision: 0,
  });
  // Closed rows remeasure the action slots via Swipeable's layout callbacks.
  // Only an active swipe needs a reset when the action widths change.
  if (swipe.active && swipe.key !== swipeActionsKey) {
    setSwipe({
      key: swipeActionsKey,
      active: false,
      confirming: false,
      revision: swipe.revision + 1,
    });
  }
  const [highlight] = useState(() => new RNAnimated.Value(0));
  const accountPubkey = useActiveAccount((s) => s.activePubkey) ?? '';
  const proximityConnectionStatus = useProximityStore((state) =>
    identityKind === 'proximity'
      ? (state.peers[conversationKey]?.connectionStatus ?? 'disconnected')
      : 'disconnected',
  );
  const profile =
    useProfile(counterpartyPubkey, liveDataEnabled) ??
    (peerProfile?.pubkey === counterpartyPubkey ? peerProfile : null);
  const isGroup = Array.isArray(groupMemberPubkeys);
  const groupPresentation = useGroupPresentation(
    accountPubkey,
    conversationName,
    groupMemberPubkeys,
    liveDataEnabled && isGroup,
  );
  const parsedGroupAction =
    isGroup && lastMessageTags ? parseGroupAction(lastMessageTags) : { status: 'none' as const };
  const actionTargetPubkey =
    parsedGroupAction.status === 'valid' &&
    (parsedGroupAction.action.type === 'invite' || parsedGroupAction.action.type === 'remove')
      ? parsedGroupAction.action.memberPubkey
      : '';
  const actionSenderProfile = useProfile(
    isGroup ? (lastMessageSenderPubkey ?? null) : null,
    liveDataEnabled && isGroup,
  );
  const actionSenderContact = useContact(
    accountPubkey,
    isGroup ? (lastMessageSenderPubkey ?? '') : '',
    liveDataEnabled && isGroup,
  );
  const actionTargetProfile = useProfile(actionTargetPubkey || null, liveDataEnabled && isGroup);
  const actionTargetContact = useContact(
    accountPubkey,
    actionTargetPubkey,
    liveDataEnabled && isGroup,
  );
  const resolvedGroupSenderName =
    isGroup && lastMessageSenderPubkey
      ? resolveDisplayName(lastMessageSenderPubkey, {
          petname: actionSenderContact?.petname,
          displayName: actionSenderProfile?.displayName,
          name: actionSenderProfile?.name,
        })
      : null;
  const groupPreviewSenderName =
    resolvedGroupSenderName && lastMessageSenderPubkey === accountPubkey
      ? t('common.you')
      : resolvedGroupSenderName;
  const actionPreview = (() => {
    if (parsedGroupAction.status !== 'valid' || !lastMessageSenderPubkey) return null;
    const actor = resolvedGroupSenderName ?? resolveDisplayName(lastMessageSenderPubkey);
    const member = actionTargetPubkey
      ? resolveDisplayName(actionTargetPubkey, {
          petname: actionTargetContact?.petname,
          displayName: actionTargetProfile?.displayName,
          name: actionTargetProfile?.name,
        })
      : '';
    if (parsedGroupAction.action.type === 'invite') {
      return t('group.invited', { actor, member });
    }
    if (parsedGroupAction.action.type === 'remove') {
      return parsedGroupAction.action.memberPubkey === lastMessageSenderPubkey
        ? t('group.left', { actor })
        : t('group.removed', { actor, member });
    }
    return parsedGroupAction.action.name
      ? t('group.renamed', { actor, name: parsedGroupAction.action.name })
      : t('group.cleared_name', { actor });
  })();
  const [contextMenuAnchor, setContextMenuAnchor] = useState<ContextMenuAnchor | null>(null);
  // Private petname (1:1 alias) wins over the published name, matching the
  // profile/contacts screens.
  const { contact, resolved } = useContactResult(
    accountPubkey,
    counterpartyPubkey ?? '',
    liveDataEnabled,
  );
  // A fresh list snapshot can supersede a cached nickname or its absence.
  // Once this row resolves, its live result wins, including a deletion.
  const hasSnapshot =
    peerContact === null ||
    (peerContact?.accountPubkey === accountPubkey && peerContact.pubkey === counterpartyPubkey);
  const petname = !resolved && hasSnapshot ? peerContact?.petname : contact?.petname;
  const blocked = useIsBlocked(accountPubkey, counterpartyPubkey ?? '', liveDataEnabled) === true;
  const swipeableRef = useRef<SwipeableMethods>(null);
  // Completion callbacks from a replaced row can arrive after its successor opens.
  const mountedRevision = useRef<number | null>(null);
  useLayoutEffect(() => {
    mountedRevision.current = swipe.revision;
    return () => {
      mountedRevision.current = null;
    };
  }, [swipe.revision]);
  const suppressDesktopSwipeReleaseRef = useRef(false);
  const openingRef = useRef(false);
  const openingResetFrameRef = useRef<number | null>(null);
  // Stable identity (not a per-render closure) so the single-open registry's
  // identity checks hold across re-renders.
  const closeSwipe = useCallback(() => swipeableRef.current?.close(), []);
  const attachSwipeable = useCallback(
    (instance: SwipeableMethods | null) => {
      swipeableRef.current = instance;
      if (!instance) return;
      return () => {
        swipeableRef.current = null;
        clearOpenSwipeable(closeSwipe);
        suppressDesktopSwipeReleaseRef.current = false;
      };
    },
    [closeSwipe],
  );

  const closeContextMenu = useCallback(() => {
    setContextMenuAnchor(null);
  }, []);

  const handleDropFiles = useCallback(
    (files: ComposerFile[]) => {
      if (!onDropFiles) return;
      closeContextMenu();
      closeOpenSwipeable();
      onDropFiles(conversationKey, identityKind, conversationName, files);
    },
    [closeContextMenu, conversationKey, conversationName, identityKind, onDropFiles],
  );
  const { targetRef: fileDropTargetRef, active: fileDragActive } = useElectronFileDrop({
    enabled: !!onDropFiles,
    onDropFiles: handleDropFiles,
  });

  const handleContextMenu = useCallback((event: DesktopContextMenuEvent) => {
    if (!IS_ELECTRON) return;
    event.preventDefault?.();
    event.stopPropagation?.();
    closeOpenSwipeable();
    const source = event.nativeEvent;
    const x = event.pageX ?? source?.pageX ?? source?.clientX;
    const y = event.pageY ?? source?.pageY ?? source?.clientY;
    if (x === undefined || y === undefined) return;
    setContextMenuAnchor({ x, y });
  }, []);

  const handleLongPress = useCallback((event: GestureResponderEvent) => {
    const { pageX, pageY } = event.nativeEvent;
    closeOpenSwipeable();
    impact('light');
    setContextMenuAnchor({ x: pageX, y: pageY });
  }, []);

  useEffect(
    () => () => {
      if (openingResetFrameRef.current != null) {
        cancelAnimationFrame(openingResetFrameRef.current);
      }
    },
    [],
  );

  const isSelf =
    !isGroup &&
    identityKind === 'relay' &&
    !!counterpartyPubkey &&
    counterpartyPubkey === accountPubkey;
  const displayName = isGroup
    ? groupPresentation.title
    : isSelf
      ? t('conversations.note_to_self')
      : conversationName ||
        resolveDisplayName(counterpartyPubkey ?? '', {
          petname,
          displayName: profile?.displayName,
          name: profile?.name,
        });

  const unread = unreadCount > 0;

  useEffect(() => {
    if (!highlighted) return;
    highlight.setValue(0.2);
    RNAnimated.timing(highlight, {
      toValue: 0,
      duration: 1500,
      useNativeDriver: !IS_WEB,
    }).start();
  }, [highlighted, highlightTick, highlight]);

  // A wide-layout active row freezes the preview that was visible on entry.
  // The memoized selector keeps returning that snapshot while composer
  // keystrokes update the store, so the row neither disappears nor re-renders
  // on each key. Leaving creates a live selector and reveals the latest draft.
  const selectDraftPreview = useMemo(
    () => createDraftPreviewSelector(conversationKey, active === true),
    [active, conversationKey],
  );
  const draft = useDraftsStore(selectDraftPreview);
  const groupWritable = !isGroup || groupMemberPubkeys?.includes(accountPubkey) === true;
  const draftText = groupWritable && draft ? draft.replace(/\s+/g, ' ').trim() : '';
  const reactionPreview = reactionPreviewEvent
    ? parseReactionPreview(reactionPreviewEvent.content, reactionPreviewEvent.tags)
    : null;

  // Leading (left→right) swipe: read/unread toggle then pin toggle. Each is
  // shown only where its handler is supplied (both are inbox-only). null when
  // neither applies, so the row has no left swipe.
  function renderLeftActions() {
    if (!onTogglePin && !onToggleUnread) return null;
    const { read, pin } = conversationSwipeColors;
    return (
      <View style={[{ flexDirection: 'row' }, webRTL && styles.rtlContent]}>
        {onToggleUnread ? (
          <SwipeAction
            inset
            onPress={() => {
              closeSwipe();
              onToggleUnread(conversationKey, unreadCount);
            }}
            icon={
              unread ? (
                <MessageCircle size={20} color={read.foreground} />
              ) : (
                <MessageCircleMore size={20} color={read.foreground} />
              )
            }
            label={t(unread ? 'conversations.read' : 'conversations.unread')}
            color={read.foreground}
            bgRest={read.fill}
          />
        ) : null}
        {onTogglePin ? (
          <SwipeAction
            inset
            onPress={() => {
              closeSwipe();
              onTogglePin(conversationKey, !!pinned);
            }}
            icon={
              <Pin
                size={20}
                color={pin.foreground}
                fill={pinned ? pin.foreground : 'transparent'}
              />
            }
            label={t(pinned ? 'conversations.unpin' : 'conversations.pin')}
            color={pin.foreground}
            bgRest={pin.fill}
          />
        ) : null}
      </View>
    );
  }

  // Trailing (right→left) swipe: mute + delete, with delete's two-step confirm
  // animated as a growing red cell (see TrailingActions).
  function renderRightActions() {
    if (!rowActionsEnabled) return null;
    return (
      <TrailingActions
        confirming={swipe.confirming}
        webRTL={webRTL}
        muted={muted}
        muteLabel={t(muted ? 'conversations.unmute' : 'conversations.mute')}
        deleteLabel={t('conversations.delete')}
        confirmLabel={t('conversations.confirm_delete')}
        onToggleMute={() => {
          closeSwipe();
          onToggleMute(conversationKey, muted);
        }}
        onRequestConfirm={() =>
          setSwipe({ ...swipe, key: swipeActionsKey, active: true, confirming: true })
        }
        onConfirmDelete={() => {
          closeSwipe();
          onDelete(conversationKey);
        }}
      />
    );
  }

  // Measure from touch-down even when the native pressed fill is delayed.
  const startOpenTrace = () => beginChatOpenTrace(conversationKey);
  const startSwipeDrag = () => {
    setSwipe((current) =>
      current.active ? current : { ...current, key: swipeActionsKey, active: true },
    );
    if (IS_ELECTRON) suppressDesktopSwipeReleaseRef.current = true;
  };

  return (
    <Swipeable
      key={swipe.revision}
      ref={attachSwipeable}
      // RNGH uses physical action positions and reads native I18nManager
      // for its layout. On web the locale direction only exists in the UI.
      containerStyle={webRTL ? styles.physicalSwipeLayout : undefined}
      childrenContainerStyle={webRTL ? styles.rtlContent : undefined}
      renderLeftActions={isRTL ? renderRightActions : renderLeftActions}
      renderRightActions={isRTL ? renderLeftActions : renderRightActions}
      // Let the vertical list claim ordinary diagonal drags before a row can
      // activate. The default 10pt offset is too easy to cross while scrolling.
      dragOffsetFromLeft={SWIPE_ACTIVATION_DISTANCE}
      dragOffsetFromRight={-SWIPE_ACTIVATION_DISTANCE}
      failOffsetY={[-SWIPE_VERTICAL_FAILURE_DISTANCE, SWIPE_VERTICAL_FAILURE_DISTANCE]}
      leftThreshold={40}
      rightThreshold={40}
      friction={2}
      // Stop at the rendered action width. This matters when unread actions are
      // disabled and the leading side contains only Pin: overdrag would expose
      // an empty second-cell-sized gap beside it.
      overshootLeft={false}
      overshootRight={false}
      // Keep a left-edge strip free for the OS back-swipe: the leading (read /
      // pin) swipe is left→right like the navigator's pop gesture, so without
      // this guard a row would swallow the back-swipe. Negative `hitSlop`
      // shrinks the pan's active area off the edge (see BACK_SWIPE_GUARD).
      hitSlop={isRTL ? { right: -BACK_SWIPE_GUARD } : { left: -BACK_SWIPE_GUARD }}
      // Single-open coordination: opening this row closes whichever row was open
      // before, and the registry lets a tap elsewhere / a scroll dismiss it.
      onSwipeableWillOpen={() => registerOpenSwipeable(closeSwipe)}
      onSwipeableOpenStartDrag={startSwipeDrag}
      onSwipeableCloseStartDrag={startSwipeDrag}
      onSwipeableOpen={() => {
        if (mountedRevision.current !== swipe.revision) return;
        suppressDesktopSwipeReleaseRef.current = false;
      }}
      // Sliding the row back (or any close) cancels a pending delete-confirm and
      // drops this row from the registry (iff it's the tracked one).
      onSwipeableClose={() => {
        if (mountedRevision.current !== swipe.revision) return;
        setSwipe({ ...swipe, active: false, confirming: false });
        clearOpenSwipeable(closeSwipe);
        suppressDesktopSwipeReleaseRef.current = false;
      }}
    >
      <DesktopPressable
        ref={fileDropTargetRef}
        fallbackHoverOpacity={false}
        pressFeedback={IS_WEB ? 'immediate' : 'delayed'}
        onContextMenu={IS_ELECTRON && rowActionsEnabled ? handleContextMenu : undefined}
        onLongPress={!IS_ELECTRON && rowActionsEnabled ? handleLongPress : undefined}
        // Visible-row warming already owns database I/O. Starting a cold read
        // under the finger cannot reliably finish before release and can return
        // decoding work exactly when navigation needs the JS thread.
        onTouchStart={IS_WEB ? undefined : startOpenTrace}
        onPressIn={IS_WEB ? startOpenTrace : undefined}
        onPress={() => {
          // React Native Web can still dispatch a click when a mouse drag ends.
          // Consume that release so it cannot immediately close the menu that
          // Swipeable just opened or navigate the row.
          if (suppressDesktopSwipeReleaseRef.current) {
            suppressDesktopSwipeReleaseRef.current = false;
            return;
          }
          // Tapping the row whose own menu is open just dismisses it (swallowed).
          // Tapping a *different* row closes that open menu but still opens this
          // chat — so a tap elsewhere both snaps the old menu shut and navigates.
          if (closeIfOpen(closeSwipe)) return;
          closeOpenSwipeable();
          if (openingRef.current) return;
          openingRef.current = true;
          // Block only a second release in this frame. The inbox screen remains
          // mounted underneath the pushed route, so retaining this lock until
          // unmount would make the row permanently inert after navigating back.
          openingResetFrameRef.current = requestAnimationFrame(() => {
            openingRef.current = false;
            openingResetFrameRef.current = null;
          });
          // Route immediately on release. A cache miss never sits between the
          // user's tap and the native stack transition.
          markChatNavigation(conversationKey);
          onPress(conversationKey, identityKind, conversationName);
        }}
        accessibilityState={{ selected: active }}
        style={{
          height: uiDensity.conversationRowHeight,
          paddingHorizontal: gutter,
          flexDirection: 'row',
          alignItems: 'center',
          gap: uiDensity.conversationRowIconGap,
          overflow: 'hidden',
          // A pinned row gets a white `surface` fill so it floats off the grey
          // page (iOS grouped-card look) while pinned at the top. Keep the base
          // opaque as it slides over swipe actions; active selection is a
          // separate neutral wash below the content so action colours cannot
          // bleed through it.
          backgroundColor: pinned ? c.surface : c.background,
        }}
      >
        {(state) => {
          const pointerFeedback =
            !swipe.active && (showPressedFill ? state.pressed : isInteractiveHovered(state));
          return (
            <>
              {active || pointerFeedback || fileDragActive ? <InteractionOverlay /> : null}
              {isGroup ? (
                <GroupAvatar
                  members={groupPresentation.avatarMembers}
                  size={uiDensity.conversationRowAvatarSize}
                  centerBounds={IS_ELECTRON}
                />
              ) : isSelf ? (
                <NoteToSelfAvatar size={uiDensity.conversationRowAvatarSize} />
              ) : (
                <Avatar
                  pubkey={counterpartyPubkey ?? '0'.repeat(64)}
                  picture={conversationPicture ?? profile?.picture}
                  name={displayName}
                  size={uiDensity.conversationRowAvatarSize}
                />
              )}
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                {/* Keep note-to-self names on the same start edge as peer names. */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View
                    style={{
                      flex: 1,
                      minWidth: 0,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: isSelf ? spacing.xs : spacing.sm,
                    }}
                  >
                    {blocked && !isSelf ? <BlockedBadge /> : null}
                    <AppText
                      variant="body"
                      weight="semibold"
                      numberOfLines={1}
                      style={{ flexShrink: 1, minWidth: 0 }}
                    >
                      {displayName}
                    </AppText>
                    {identityKind === 'proximity' ? (
                      <NearbyBadge status={proximityConnectionStatus} />
                    ) : null}
                    {isSelf ? <SelfBadge iconOnly /> : null}
                    {muted ? (
                      <BellOffBold
                        size={uiDensity.conversationStatusIconSize}
                        color={c.textMuted}
                        style={{ flexShrink: 0 }}
                      />
                    ) : null}
                  </View>
                  {updatedAt != null ? (
                    <ConversationTimestamp
                      timestamp={updatedAt}
                      nowTs={currentMinute === undefined ? undefined : currentMinute * 60}
                    />
                  ) : null}
                </View>
                {/* Bottom line: the message preview takes the full width, with the
                    unread count tucked to its right *only when there is one* — so a row
                    with no badge uses the whole line. Muted shows the calm `neutral`
                    count (not red, and not summed into the tab badge); unmuted shows
                    the notification-red count. */}
                <View
                  style={{
                    minHeight: typography.body.lineHeight,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  {draftText ? (
                    <AppText variant="body" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                      <>
                        <AppText variant="body" tone="danger" weight="medium">
                          {t('conversations.draft')}{' '}
                        </AppText>
                        {draftText}
                      </>
                    </AppText>
                  ) : reactionPreview ? (
                    <AppText
                      variant="body"
                      numberOfLines={1}
                      style={{ flex: 1, color: c.notification }}
                    >
                      {reactionPreviewText(t, reactionPreview)}
                    </AppText>
                  ) : actionPreview ? (
                    <AppText variant="body" tone="muted" numberOfLines={1} style={{ flex: 1 }}>
                      {actionPreview}
                    </AppText>
                  ) : (
                    <MessagePreviewText
                      content={lastMessagePreview ?? ''}
                      tags={lastMessageTags}
                      invoiceRole={lastMessageFromSelf ? 'sent' : 'received'}
                      senderName={isGroup ? groupPreviewSenderName : undefined}
                    />
                  )}
                  {unreadCount > 0 ? (
                    <CountBadge
                      count={unreadCount}
                      mode={unreadBadgeMode}
                      tone={muted ? 'neutral' : 'notification'}
                      size="sm"
                    />
                  ) : null}
                </View>
              </View>
              <RNAnimated.View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: c.text,
                    opacity: highlight,
                  },
                  { pointerEvents: 'none' },
                ]}
              />
            </>
          );
        }}
      </DesktopPressable>
      {contextMenuAnchor ? (
        <ContextMenu
          anchor={contextMenuAnchor}
          density={MENU_DENSITY}
          align={IS_ELECTRON ? 'start' : 'center'}
          placement={IS_ELECTRON ? 'below' : 'auto'}
          items={conversationMenuItems(t, c, {
            unread,
            pinned: !!pinned,
            muted,
            onToggleUnread: onToggleUnread
              ? () => onToggleUnread(conversationKey, unreadCount)
              : undefined,
            onTogglePin: onTogglePin ? () => onTogglePin(conversationKey, !!pinned) : undefined,
            onToggleMute: rowActionsEnabled
              ? () => onToggleMute(conversationKey, muted)
              : undefined,
            onDelete: rowActionsEnabled ? () => onDelete(conversationKey) : undefined,
          })}
          onClose={closeContextMenu}
        />
      ) : null}
    </Swipeable>
  );
}

/** FlatList rechecks every mounted row when its selection `extraData` changes.
 * Shallow prop equality stops that check at the row boundary, so only the old
 * and new selected rows render; hooks inside all other visible rows stay idle. */
export const ConversationListItem = memo(ConversationListItemBase);

// React Native Web also accepts writingDirection on View.
const styles = StyleSheet.create<Record<'physicalSwipeLayout' | 'rtlContent', TextStyle>>({
  physicalSwipeLayout: { writingDirection: 'ltr' },
  rtlContent: { writingDirection: 'rtl' },
});

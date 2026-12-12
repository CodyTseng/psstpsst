import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import { type ReactNode, useContext, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Animated,
  Easing,
  Platform,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { AppText } from '@/components/common/AppText';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { ButtonGroupFeedbackContext, groupedButtonFeedbackInset, InteractionOverlay } from '@/components/common/InteractionOverlay';
import { useFocusedOverlayDismiss } from '@/components/common/use-focused-overlay-dismiss';
import { useOverlayPresentation } from '@/hooks/use-overlay-presentation';
import {
  ACTION_MENU_ICON_SIZE,
  ACTION_MENU_METRICS,
  ACTION_MENU_PADDING,
  ActionMenuPanel,
  actionMenuChromeHeight,
  actionMenuHeight,
  type ActionMenuDensity,
  type ActionMenuItem,
} from '@/components/common/ActionMenuPanel';
import { CustomEmojiImage } from '@/components/emoji/CustomEmojiImage';
import { useIsRTL } from '@/i18n/direction';
import type { FileAttachmentMeta } from '@/lib/nostr/file-tags';
import { IS_ANDROID, IS_ELECTRON, IS_IOS } from '@/lib/platform';
import type { ReactionAggregate } from '@/lib/nostr/reactions';
import {
  quickReactionKey,
  quickReactionLabel,
  type QuickReaction,
} from '@/lib/nostr/quick-reaction';
import type { MessageDelivery } from '@/stores/delivery-status.store';
import {
  emojiSize,
  radius,
  spacing,
  useEffectiveColorScheme,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';
import { insetIconViewBox } from '@/theme/icons';

import { BubbleBody, type RemoteContentMode } from './BubbleBody';
import { ElectronHoverGroup } from './electron-hover-group';
import type { EmojiPickerPopoverAnchor } from './EmojiPickerSheet';
import { MessageActionMenuHost } from './message-action-menu-host';
import {
  placeDesktopMessageActionMenu,
  placeTouchMessageActionMenu,
  resolveMessageOverlayWindowGeometry,
} from './message-action-menu-placement';
import type { BubbleRect, MessageBubbleReplyPreview } from './MessageBubble';
import { ReactionsRow } from './ReactionsRow';

/** A row in the context menu below the lifted bubble. */
export type MessageMenuAction = {
  key: string;
  label: string;
  icon: ReactNode;
  /** Renders the row in the danger colour (e.g. Delete). */
  destructive?: boolean;
  onPress: () => void;
};

/** The data needed to render the lifted bubble copy (a subset of BubbleBody). */
export type LiftedBubble = {
  content: string;
  tags?: string[][] | null;
  isSelf: boolean;
  createdAt: number;
  rumorId?: string;
  persistedDelivery?: MessageDelivery | null;
  replyTo?: MessageBubbleReplyPreview | null;
  attachment?: FileAttachmentMeta | null;
  attachmentSenderPubkey?: string;
  remoteContentMode?: RemoteContentMode;
  reactions?: ReactionAggregate[];
  /** Exact custom body for non-message rows such as failed uploads. */
  renderBody?: ReactNode;
};

type Props = {
  visible: boolean;
  /** Where the source bubble sits on screen — anchors the floating cluster. */
  rect: BubbleRect | null;
  bubble: LiftedBubble | null;
  /** The chat content viewport in window coords (titlebar bottom → input top).
   * The lifted copy is clipped to this so the part of the bubble scrolled under
   * the header / input is never painted — otherwise it would pop above the
   * titlebar as the menu opens and snap back as it closes. Defaults to the safe
   * area when absent. (Pill/menu still use the full safe area — they may float
   * over the blurred header/input.) */
  contentTop?: number;
  contentBottom?: number;
  /** Unicode or custom quick reactions shown above the bubble. */
  quickEmojis: QuickReaction[];
  /** Quick-reaction identities already used by the active account. */
  reactedReactionKeys?: string[];
  onReact: (reaction: QuickReaction) => void;
  /** Tap the "⋯" → open the full emoji picker. */
  onMore: (anchor?: EmojiPickerPopoverAnchor) => void;
  actions: MessageMenuAction[];
  onClose: () => void;
  /** Fired once the exit animation finishes and the menu has unmounted. Use it
   * to open another modal (e.g. the emoji picker) only after this one is gone —
   * iOS can't present two modals at once (the second silently fails and the
   * stuck one freezes touches). */
  onClosed?: () => void;
  skipCloseAnimation?: boolean;
  hideReactions?: boolean;
};

const MARGIN = 12;
const GAP = 10;
// Electron stacks the reaction pill against the action panel (same side):
// there they read as one cluster, so their gap tightens below the surface GAP.
const ELECTRON_PILL_MENU_STACKED_GAP = spacing.xs;
const PILL_BUTTON_SIZE = 40;
const PILL_MORE_ICON_SIZE = 22;
// How far up from a clipped copy's bottom edge it fades out into the backdrop.
const FADE_H = 48;
const ELECTRON_HOVER_CLOSE_DELAY_MS = 120;
// Slack around each Electron hover surface (source bubble / pill / menu). It
// bridges the intentional GAP between them and adds pointer-error margin, so
// crossing from one surface to another never reads as leaving the cluster.
const ELECTRON_HOVER_SLACK = 16;

type HoverRect = { left: number; top: number; right: number; bottom: number };

const MENU_DENSITY: ActionMenuDensity = IS_ELECTRON ? 'pointer' : 'touch';
export const MESSAGE_ACTION_MENU_ICON_SIZE = ACTION_MENU_ICON_SIZE[MENU_DENSITY];

type ReactionPillButtonProps = {
  active?: boolean;
  width: number;
  accessibilityLabel: string;
  children: ReactNode;
  measureAnchorOnPress?: boolean;
  onPress: (anchor?: EmojiPickerPopoverAnchor) => void;
};

function ReactionPillButton({
  active = false,
  width,
  accessibilityLabel,
  children,
  measureAnchorOnPress = false,
  onPress,
}: ReactionPillButtonProps) {
  const c = useThemeColors();
  const buttonFeedbackInset = useContext(ButtonGroupFeedbackContext);
  const buttonRef = useRef<View>(null);

  function handlePress() {
    const button = buttonRef.current;
    if (!measureAnchorOnPress || !button) {
      onPress();
      return;
    }
    button.measureInWindow((x, y, width, height) => {
      onPress({ x, y, width, height });
    });
  }

  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={handlePress}
      hitSlop={IS_ELECTRON ? 0 : 2}
      style={({ pressed }) => ({
        width,
        height: PILL_BUTTON_SIZE,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active
          ? c.accentSoft
          : pressed && !buttonFeedbackInset ? c.interactionOverlay : 'transparent',
      })}
    >
      {({ pressed }) => (
        <>
          {pressed && !active && buttonFeedbackInset > 0 ? (
            <InteractionOverlay borderRadius={radius.full} inset={buttonFeedbackInset} />
          ) : null}
          {children}
        </>
      )}
    </Pressable>
  );
}

/**
 * Message context menu. Touch platforms focus the source with a backdrop and a
 * pixel-identical lifted copy; Electron keeps the original bubble as the only
 * copy and presents the reaction pill and pointer-density menu immediately.
 * Touch placement follows the measured bubble. Electron placement follows the
 * context-menu pointer while retaining the bubble rect for hover dismissal.
 */
export function MessageActionMenu({
  visible,
  rect,
  bubble,
  contentTop,
  contentBottom,
  quickEmojis,
  reactedReactionKeys = [],
  onReact,
  onMore,
  actions,
  onClose,
  onClosed,
  skipCloseAnimation = false,
  hideReactions = false,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const scheme = useEffectiveColorScheme();
  const surfaceShadow = useSurfaceShadow();
  const isRTL = useIsRTL();
  const insets = useSafeAreaInsets();
  const { width: W, height: H } = useWindowDimensions();
  const keyboardHeight = useKeyboardState(({ isVisible, height }) => IS_ANDROID && isVisible ? height : 0);
  useFocusedOverlayDismiss(visible, onClose);

  // Retain the last valid render data so the *exit* animation can keep painting
  // the menu after the parent clears rect/bubble on close.
  const dataRef = useRef<{
    rect: BubbleRect;
    bubble: LiftedBubble;
    actions: MessageMenuAction[];
    contentTop?: number;
    contentBottom?: number;
  } | null>(null);
  if (visible && rect && bubble) {
    dataRef.current = {
      rect,
      bubble,
      actions,
      contentTop,
      contentBottom,
    };
  }

  // One progress value drives every part: backdrop blur fades in, the lifted
  // The preview stays in its allocated position while the controls fade and scale in.
  const progress = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const hoverGroupRef = useRef<ElectronHoverGroup<'cluster'> | null>(null);
  if (hoverGroupRef.current == null) {
    hoverGroupRef.current = new ElectronHoverGroup(ELECTRON_HOVER_CLOSE_DELAY_MS, () =>
      onCloseRef.current(),
    );
  }
  // The Electron hover-dismiss region: the source-bubble, pill, and menu rects,
  // each inflated by ELECTRON_HOVER_SLACK. Filled during render (like dataRef).
  const hoverRectsRef = useRef<HoverRect[]>([]);
  const [mounted, setMounted] = useState(visible);
  useOverlayPresentation(visible || mounted);

  // Drive Electron hover dismissal from a window-level pointermove hit-test
  // against the inflated cluster rects. Per-element hover events (onHoverIn/Out,
  // onPointerEnter/Leave) churn out/in pairs when the pointer crosses child
  // content — and RNW can drop the re-enter — so they closed the menu while the
  // pointer was still over the message. One union hit-test has no such seam.
  useEffect(() => {
    if (!IS_ELECTRON || !visible) return;
    const group = hoverGroupRef.current;
    if (!group) return;
    const handlePointerMove = (e: PointerEvent) => {
      const inside = hoverRectsRef.current.some(
        (r) =>
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom,
      );
      if (inside) group.enter('cluster');
      else group.leave('cluster');
    };
    window.addEventListener('pointermove', handlePointerMove, true);
    return () => window.removeEventListener('pointermove', handlePointerMove, true);
  }, [visible]);

  const getCloseDuration = useEffectEvent(() => IS_ELECTRON || skipCloseAnimation ? 0 : 160);
  useEffect(() => {
    if (!visible) hoverGroupRef.current?.reset();
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: IS_ELECTRON ? 0 : 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    } else {
      Animated.timing(progress, {
        toValue: 0,
        duration: getCloseDuration(),
        easing: Easing.in(Easing.cubic),
        useNativeDriver: Platform.OS !== 'web',
      }).start(({ finished }) => {
        if (finished) {
          setMounted(false);
          onClosed?.();
        }
      });
    }
  }, [visible, progress]);
  useEffect(
    () => () => hoverGroupRef.current?.reset(),
    [],
  );

  if (!mounted || !dataRef.current) return null;

  const view = dataRef.current;
  // Expo 57 / RN 0.86 edge-to-edge Android includes the viewport offset in
  // measureInWindow. The overlay shares that window coordinate space, so
  // applying the status-bar inset again would move every lifted copy.
  const {
    rect: vRect,
    bodyRect: vBodyRect,
    contentTop: contentViewportTop,
    contentBottom: contentViewportBottom,
  } = resolveMessageOverlayWindowGeometry({
    rect: view.rect,
    contentTop: view.contentTop,
    contentBottom: view.contentBottom,
  });
  const vBubble = view.bubble;
  const vActions = view.actions;
  const menuItems: ActionMenuItem[] = vActions.map((action) => ({
    key: action.key,
    title: action.label,
    icon: action.icon,
    tone: action.destructive ? 'danger' : 'default',
    separatorBefore: action.destructive,
    onPress: action.onPress,
  }));
  const isSelf = vBubble.isSelf;
  const wantsReactionPill = !hideReactions && vBubble.renderBody == null;

  const menuMetrics = ACTION_MENU_METRICS[MENU_DENSITY];
  const menuH = actionMenuHeight(menuItems, MENU_DENSITY);
  const safeTop = insets.top + MARGIN;
  // Android's overlay window preserves keyboard focus but is laid out at full height.
  const safeBottom = H - Math.max(insets.bottom, keyboardHeight) - MARGIN;
  const safeLeft = insets.left + MARGIN;
  const safeRight = W - insets.right - MARGIN;

  const pillChildCount = quickEmojis.length + 1; // Reactions and More.
  const pillFeedbackInset = quickEmojis.length > 0 ? groupedButtonFeedbackInset : 0;
  // Match the menu's visible clearance, including the inset within each button.
  const pillPadding = ACTION_MENU_PADDING - pillFeedbackInset;
  const pillHeight = PILL_BUTTON_SIZE + pillPadding * 2;
  const pillSpacing = pillPadding * (pillChildCount + 1); // Outer insets and gaps between buttons.
  const pillButtonWidth = Math.min(PILL_BUTTON_SIZE, (safeRight - safeLeft - pillSpacing) / pillChildCount);
  const pillW = pillSpacing + pillChildCount * pillButtonWidth;
  const safeHeight = Math.max(0, safeBottom - safeTop);
  const menuChromeHeight = actionMenuChromeHeight();
  const bubbleTop = vRect.y;
  const bubbleBottom = vRect.y + vRect.height;
  const menuMinimumHeight = menuMetrics.rowHeight + menuChromeHeight;
  const showReactionPill = wantsReactionPill && pillButtonWidth >= PILL_MORE_ICON_SIZE && (IS_ELECTRON ||
    safeHeight >= pillHeight + GAP + menuMinimumHeight);
  const touchMenuHeight = Math.min(menuH, safeHeight - (showReactionPill ? pillHeight + GAP : 0));
  const copyStart = isRTL ? W - vRect.x - vRect.width : vRect.x;
  const bodyStart = isRTL
    ? vRect.x + vRect.width - vBodyRect.x - vBodyRect.width
    : vBodyRect.x - vRect.x;

  // Keep the preview aligned to the source and give the controls priority
  // when the gutters cannot fit them around the full preview.
  const touchPlacement = placeTouchMessageActionMenu({
    bubbleTop,
    bubbleBottom,
    contentTop: contentViewportTop ?? safeTop,
    contentBottom: contentViewportBottom ?? safeBottom,
    safeTop,
    safeBottom,
    pillHeight,
    menuHeight: touchMenuHeight,
    menuTopInset: insets.top,
    compactGap: spacing.xs / 2,
    showPill: showReactionPill,
    gap: GAP,
  });
  const { visibleTop, visibleBottom } = touchPlacement;
  let menuHeight = IS_ELECTRON ? menuH : touchMenuHeight;
  let { pillTop, menuTop } = touchPlacement;

  // Compare the painted slice with the original source and body frames.
  const copyTop = visibleTop;
  const copyH = Math.max(0, visibleBottom - visibleTop);
  const copyOffset = bubbleTop - visibleTop;
  const fadeTop = bubbleTop < visibleTop;
  const fadeBottom = bubbleBottom > visibleBottom;
  const bodyFadeTop = vBodyRect.y < visibleTop;
  const bodyFadeBottom = vBodyRect.y + vBodyRect.height > visibleBottom;
  const clipped = fadeTop || fadeBottom;
  const fadeFrac = Math.min(0.5, FADE_H / Math.max(1, copyH));

  // Horizontal: align the cluster to the bubble's side, clamped to the margins.
  const leftFor = (w: number) => Math.max(safeLeft, Math.min(vRect.x, safeRight - w));
  const rightFor = (w: number) =>
    Math.max(W - safeRight, Math.min(W - (vRect.x + vRect.width), W - safeLeft - w));
  let menuSide: { left?: number; right?: number } = isSelf
    ? { right: rightFor(menuMetrics.width) }
    : { left: leftFor(menuMetrics.width) };
  let pillSide: { left?: number; right?: number } = isSelf
    ? { right: rightFor(pillW) }
    : { left: leftFor(pillW) };

  if (IS_ELECTRON && vRect.pointer) {
    const pointerPlacement = placeDesktopMessageActionMenu({
      anchor: vRect.pointer,
      safeLeft,
      safeRight,
      safeTop,
      safeBottom,
      menuWidth: menuMetrics.width,
      menuHeight: menuH,
      pillWidth: pillW,
      pillHeight,
      showPill: showReactionPill,
      gap: GAP,
      stackedGap: ELECTRON_PILL_MENU_STACKED_GAP,
    });
    menuTop = pointerPlacement.menuTop;
    menuHeight = pointerPlacement.menuHeight;
    pillTop = pointerPlacement.pillTop;
    menuSide = { left: pointerPlacement.menuLeft };
    pillSide = { left: pointerPlacement.pillLeft };
  }

  if (IS_ELECTRON) {
    const inflate = (x: number, y: number, w: number, h: number): HoverRect => ({
      left: x - ELECTRON_HOVER_SLACK,
      top: y - ELECTRON_HOVER_SLACK,
      right: x + w + ELECTRON_HOVER_SLACK,
      bottom: y + h + ELECTRON_HOVER_SLACK,
    });
    const rects = [inflate(vRect.x, vRect.y, vRect.width, vRect.height)];
    if (showReactionPill) {
      const pillLeft = pillSide.left ?? W - (pillSide.right ?? MARGIN) - pillW;
      rects.push(inflate(pillLeft, pillTop, pillW, pillHeight));
    }
    const menuLeft = menuSide.left ?? W - (menuSide.right ?? MARGIN) - menuMetrics.width;
    rects.push(inflate(menuLeft, menuTop, menuMetrics.width, menuHeight));
    hoverRectsRef.current = rects;
  }

  // Scale each control within its allocated frame during entry and exit.
  const popOpacity = progress.interpolate({
    inputRange: [0.2, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const popScale = progress.interpolate({
    inputRange: [0.2, 1],
    outputRange: [0.8, 1],
    extrapolate: 'clamp',
  });
  function renderLiftedMessage() {
    if (vBubble.renderBody) return vBubble.renderBody;
    return (
      <View style={{ width: vRect.width, minWidth: 0 }}>
        <View
          style={{
            // Keep the source body frame even when reactions make the cluster wider.
            alignSelf: 'flex-start',
            marginStart: bodyStart,
            marginTop: vBodyRect.y - vRect.y,
            width: vBodyRect.width,
            height: vBodyRect.height,
          }}
        >
          <BubbleBody
            content={vBubble.content}
            tags={vBubble.tags}
            isSelf={vBubble.isSelf}
            createdAt={vBubble.createdAt}
            rumorId={vBubble.rumorId}
            persistedDelivery={vBubble.persistedDelivery}
            replyTo={vBubble.replyTo}
            layout={view.rect.layout}
            attachment={vBubble.attachment}
            attachmentSenderPubkey={vBubble.attachmentSenderPubkey}
            remoteContentMode={vBubble.remoteContentMode}
            liftedCopy
            squareTop={bodyFadeTop}
            squareBottom={bodyFadeBottom}
          />
        </View>
        <ReactionsRow
          reactions={vBubble.reactions ?? []}
          isSelfBubble={vBubble.isSelf}
          onTapReaction={() => {}}
        />
      </View>
    );
  }

  const overlayContent = (
    <>
      {/* Electron keeps this layer visually transparent but still uses it to
          dismiss the menu when the user clicks outside its floating surfaces. */}
      <Animated.View style={{ flex: 1, opacity: IS_ELECTRON ? 1 : progress }}>
        {!IS_ELECTRON && Platform.OS === 'ios' ? (
          <BlurView
            intensity={32}
            tint={scheme === 'dark' ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        {/* A faint scrim over the blur for focus/depth (iOS context menus dim a
            touch on top of the blur). Doubles as a fallback dim if the native
            blur module isn't in the build yet. */}
        <Pressable
          accessible={false}
          tabIndex={-1}
          style={[
            StyleSheet.absoluteFill,
            IS_ELECTRON && { outlineWidth: 0 },
            !IS_ELECTRON && {
              backgroundColor:
                Platform.OS === 'android'
                  ? c.overlayStrong
                  : scheme === 'dark'
                    ? 'rgba(0,0,0,0.28)'
                    : 'rgba(0,0,0,0.08)',
            },
          ]}
          onPress={onClose}
        />
      </Animated.View>

      {/* Foreground cluster. pointerEvents box-none lets backdrop taps through
          everywhere except the pill/menu. */}
      <View
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'box-none' }}
      >
        {/* The transparent Modal sits above the source message. Mirror its exact
            measured rect so a click on the source message dismisses the menu —
            hover dismissal is handled by the window-level union hit-test. */}
        {IS_ELECTRON ? (
          <Pressable
            accessible={false}
            tabIndex={-1}
            onPress={onClose}
            style={{
              position: 'absolute',
              top: vRect.y,
              left: vRect.x,
              width: vRect.width,
              height: vRect.height,
              outlineWidth: 0,
            }}
          />
        ) : null}

        {/* Reaction pill — failed local uploads have no published rumor to react to. */}
        {showReactionPill ? (
          <Animated.View
            style={{
              position: 'absolute',
              top: pillTop,
              ...pillSide,
              width: pillW,
              flexDirection: 'row',
              alignItems: 'center',
              gap: pillPadding,
              borderRadius: radius.full,
              padding: pillPadding,
              // UIKit samples the backdrop while the pill scales at full opacity.
              opacity: IS_ELECTRON || IS_IOS ? 1 : popOpacity,
              pointerEvents: visible ? 'auto' : 'none',
              transform: IS_ELECTRON
                ? undefined
                : [{ scale: popScale }],
              ...surfaceShadow,
            }}
          >
            <FloatingMaterial />
            <ButtonGroupFeedbackContext.Provider value={pillFeedbackInset}>
              {quickEmojis.map((reaction) => {
                const reactionId = quickReactionKey(reaction);
                const active = reactedReactionKeys.includes(reactionId);
                return (
                  <ReactionPillButton
                    key={reactionId}
                    width={pillButtonWidth}
                    accessibilityLabel={quickReactionLabel(reaction)}
                    onPress={() => onReact(reaction)}
                    active={active}
                  >
                    {typeof reaction === 'string' ? (
                      <AppText style={emojiSize.quickReactionPill}>{reaction}</AppText>
                    ) : (
                      <CustomEmojiImage
                        emoji={reaction}
                        size={emojiSize.quickReactionPillImage}
                        clickable={false}
                      />
                    )}
                  </ReactionPillButton>
                );
              })}
              <ReactionPillButton
                width={pillButtonWidth}
                accessibilityLabel={t('chat.emoji.open')}
                measureAnchorOnPress={IS_ELECTRON}
                onPress={onMore}
              >
                <Ellipsis
                  {...insetIconViewBox(22)}
                  size={PILL_MORE_ICON_SIZE}
                  color={c.textMuted}
                  fill={c.textMuted}
                />
              </ReactionPillButton>
            </ButtonGroupFeedbackContext.Provider>
          </Animated.View>
        ) : null}

        {/* The preview is non-interactive. A tall, clipped preview fades at
            the cut edges while the panel and reactions stay fully usable. */}
        {!IS_ELECTRON && copyH > 0 ? (
          clipped ? (
            <View
              style={{
                position: 'absolute',
                top: copyTop,
                start: copyStart,
                width: vRect.width,
                height: copyH,
                pointerEvents: 'none',
              }}
            >
              <MaskedView
                style={{ flex: 1 }}
                maskElement={
                  <Svg width={vRect.width} height={copyH}>
                    <Defs>
                      <LinearGradient id="liftFade" x1="0" y1="0" x2="0" y2="1">
                        {/* Dissolve only at an edge that's actually cut. */}
                        <Stop offset="0" stopColor="#fff" stopOpacity={fadeTop ? 0 : 1} />
                        <Stop offset={fadeFrac} stopColor="#fff" stopOpacity={1} />
                        <Stop offset={1 - fadeFrac} stopColor="#fff" stopOpacity={1} />
                        <Stop offset="1" stopColor="#fff" stopOpacity={fadeBottom ? 0 : 1} />
                      </LinearGradient>
                    </Defs>
                    <Rect
                      x="0"
                      y="0"
                      width={vRect.width}
                      height={copyH}
                      fill="url(#liftFade)"
                    />
                  </Svg>
                }
              >
                {/* Keep the full copy aligned with the visible slice. */}
                <View style={{ marginTop: copyOffset }}>
                  {renderLiftedMessage()}
                </View>
              </MaskedView>
            </View>
          ) : (
            <View
              style={{
                position: 'absolute',
                top: copyTop,
                start: copyStart,
                width: vRect.width,
                pointerEvents: 'none',
              }}
            >
              {renderLiftedMessage()}
            </View>
          )
        ) : null}

        {/* Action menu */}
        <Animated.View
          style={{
            position: 'absolute',
            top: menuTop,
            ...menuSide,
            opacity: IS_ELECTRON ? 1 : popOpacity,
            transform: IS_ELECTRON
              ? undefined
              : [{ scale: popScale }],
          }}
        >
          <ActionMenuPanel
            density={MENU_DENSITY}
            items={menuItems}
            scrollableHeight={menuHeight < menuH ? Math.max(0, menuHeight - menuChromeHeight) : undefined}
          />
        </Animated.View>
      </View>
    </>
  );

  return (
    <MessageActionMenuHost active={visible} onClose={onClose}>
      {overlayContent}
    </MessageActionMenuHost>
  );
}

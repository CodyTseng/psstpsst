import Ellipsis from 'lucide-react-native/icons/ellipsis';
import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/common/BottomSheet';
import { IconButton } from '@/components/common/IconButton';
import { ListGroup } from '@/components/common/ListGroup';
import { ListRow } from '@/components/common/ListRow';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { AppText } from '@/components/common/AppText';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import {
  ButtonGroupFeedbackContext,
  groupedButtonFeedbackInset,
} from '@/components/common/InteractionOverlay';
import { useFocusedOverlayDismiss } from '@/components/common/use-focused-overlay-dismiss';
import { useOverlayPresentation } from '@/hooks/use-overlay-presentation';
import {
  ACTION_MENU_ICON_SIZE,
  ACTION_MENU_METRICS,
  ACTION_MENU_PADDING,
  ActionMenuPanel,
  actionMenuChromeHeight,
  actionMenuHeight,
  type ActionMenuItem,
} from '@/components/common/ActionMenuPanel';
import { CustomEmojiImage } from '@/components/emoji/CustomEmojiImage';
import type { ReactionAggregate } from '@/lib/nostr/reactions';
import { IS_ELECTRON } from '@/lib/platform';
import {
  quickReactionKey,
  quickReactionLabel,
  type QuickReaction,
} from '@/lib/nostr/quick-reaction';
import { emojiSize, radius, spacing, uiDensity, useSurfaceShadow, useThemeColors } from '@/theme';
import { insetIconViewBox } from '@/theme/icons';

import { ElectronHoverGroup } from './electron-hover-group';
import type { EmojiPickerPopoverAnchor } from './EmojiPickerSheet';
import { placeDesktopMessageActionMenu } from './message-action-menu-placement';
import type { BubbleRect } from './MessageBubble';

export type MessageMenuAction = {
  key: string;
  label: string;
  icon: ReactNode;
  /** Renders the row in the danger colour (e.g. Delete). */
  destructive?: boolean;
  onPress: () => void;
};

type Props = {
  visible: boolean;
  rect?: BubbleRect;
  quickEmojis: QuickReaction[];
  reactions?: readonly ReactionAggregate[];
  onRetract: (reactionId: string) => void;
  onReact: (reaction: QuickReaction) => void;
  /** Tap the "⋯" → open the full emoji picker. */
  onMore: (anchor?: EmojiPickerPopoverAnchor) => void;
  actions: MessageMenuAction[];
  onClose: () => void;
  onClosed: () => void;
  hideReactions?: boolean;
};

const PILL_BUTTON_SIZE = 40;
const PILL_MORE_ICON_SIZE = 22;
const ELECTRON_HOVER_CLOSE_DELAY_MS = 120;
const ELECTRON_HOVER_SLACK = 16;

export const MESSAGE_ACTION_MENU_ICON_SIZE =
  ACTION_MENU_ICON_SIZE[IS_ELECTRON ? 'pointer' : 'touch'];

function pillMetrics(count: number) {
  const feedbackInset = count > 0 ? groupedButtonFeedbackInset : 0;
  const padding = ACTION_MENU_PADDING - feedbackInset;
  const slots = count + 1;
  const gutters = (slots + 1) * padding;
  return {
    feedbackInset,
    padding,
    height: PILL_BUTTON_SIZE + padding * 2,
    width: slots * PILL_BUTTON_SIZE + gutters,
    minWidth: slots * PILL_MORE_ICON_SIZE + gutters,
  };
}

function QuickReactions({ quickEmojis, reactions = [], onReact, onRetract, onMore }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const shadow = useSurfaceShadow();
  const moreRef = useRef<View>(null);
  const { padding, feedbackInset, width } = pillMetrics(quickEmojis.length);
  const buttonSize = IS_ELECTRON ? PILL_BUTTON_SIZE : uiDensity.iconButtonSize;
  const slot = IS_ELECTRON ? styles.pointerSlot : styles.sheetSlot;

  const selfReactionIds = new Map<string, string>();
  for (const { selfReacted, selfReactionId, customEmoji, emoji } of reactions) {
    if (selfReacted && selfReactionId) {
      selfReactionIds.set(quickReactionKey(customEmoji ?? emoji), selfReactionId);
    }
  }

  function openPicker() {
    if (!IS_ELECTRON || !moreRef.current) return onMore();
    moreRef.current.measureInWindow((x, y, width, height) => onMore({ x, y, width, height }));
  }

  return (
    <View
      style={
        IS_ELECTRON
          ? {
              alignSelf: 'center',
              width,
              maxWidth: '100%',
              flexDirection: 'row',
              borderRadius: radius.full,
              padding,
              gap: padding,
              ...shadow,
            }
          : styles.sheetReactions
      }
    >
      {IS_ELECTRON ? <FloatingMaterial /> : null}
      <ButtonGroupFeedbackContext.Provider value={feedbackInset}>
        {quickEmojis.map((reaction) => {
          const key = quickReactionKey(reaction);
          const ownId = selfReactionIds.get(key);
          return (
            <IconButton
              key={key}
              size={buttonSize}
              style={slot}
              accessibilityLabel={quickReactionLabel(reaction)}
              accessibilityState={{ selected: !!ownId }}
              onPress={() => (ownId ? onRetract(ownId) : onReact(reaction))}
              icon={
                <>
                  {typeof reaction === 'string' ? (
                    <AppText
                      style={IS_ELECTRON ? emojiSize.quickReactionPill : emojiSize.sheetReaction}
                    >
                      {reaction}
                    </AppText>
                  ) : (
                    <CustomEmojiImage
                      emoji={reaction}
                      size={
                        IS_ELECTRON
                          ? emojiSize.quickReactionPillImage
                          : emojiSize.sheetReactionImage
                      }
                      clickable={false}
                    />
                  )}
                  {ownId ? (
                    <View
                      testID="quick-reaction-selected"
                      pointerEvents="none"
                      style={[styles.selectedDot, { backgroundColor: c.accent }]}
                    />
                  ) : null}
                </>
              }
            />
          );
        })}
        <View ref={moreRef} style={slot}>
          <IconButton
            size={buttonSize}
            style={{ width: '100%' }}
            accessibilityLabel={t('chat.emoji.open')}
            onPress={openPicker}
            icon={
              <Ellipsis
                {...insetIconViewBox(22)}
                size={PILL_MORE_ICON_SIZE}
                color={c.textMuted}
                fill={c.textMuted}
              />
            }
          />
        </View>
      </ButtonGroupFeedbackContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  selectedDot: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: spacing.xs / 2,
    width: 5,
    height: 5,
    borderRadius: radius.full,
  },
  pointerSlot: { width: PILL_BUTTON_SIZE, flexShrink: 1 },
  sheetReactions: { flexDirection: 'row', alignItems: 'center', minHeight: spacing['3xl'] },
  sheetSlot: { flex: 1, minWidth: 0, alignItems: 'center' },
});

export function MessageActionMenu(props: Props) {
  return IS_ELECTRON ? <DesktopMenu {...props} /> : <MessageActionSheet {...props} />;
}

function MessageActionSheet(props: Props) {
  // BottomSheet keeps the closing content mounted. Back, taps and drag dismissal
  // must not overwrite the first selection while the next modal is pending.
  const closing = useRef(false);
  useLayoutEffect(() => {
    closing.current = !props.visible;
  }, [props.visible]);

  function choose(action: () => void) {
    if (closing.current) return;
    closing.current = true;
    action();
  }

  function group(actions: MessageMenuAction[]) {
    if (!actions.length) return null;
    return (
      <ListGroup style={{ borderWidth: 0 }}>
        {actions.map((action) => (
          <ListRow
            key={action.key}
            compact
            accessibilityRole="button"
            title={action.label}
            titleTone={action.destructive ? 'danger' : 'default'}
            icon={action.icon}
            onPress={() => choose(action.onPress)}
          />
        ))}
      </ListGroup>
    );
  }

  return (
    <BottomSheet
      visible={props.visible}
      onClose={() => choose(props.onClose)}
      onClosed={props.onClosed}
      fixedSubheader={
        props.hideReactions ? undefined : (
          <QuickReactions
            {...props}
            onReact={(reaction) => choose(() => props.onReact(reaction))}
            onRetract={(id) => choose(() => props.onRetract(id))}
            onMore={() => choose(props.onMore)}
          />
        )
      }
      fixedSubheaderStyle={{ paddingBottom: spacing.sm }}
      contentStyle={{ gap: spacing.md }}
    >
      {group(props.actions.filter((action) => !action.destructive))}
      {group(props.actions.filter((action) => action.destructive))}
    </BottomSheet>
  );
}

function DesktopMenu(props: Props) {
  const { visible, rect, onClose, onClosed } = props;
  useFocusedOverlayDismiss(visible, onClose);
  useOverlayPresentation(visible);
  const wasVisible = useRef(false);
  useEffect(() => {
    const closed = wasVisible.current && !visible;
    wasVisible.current = visible;
    if (closed) onClosed();
  }, [visible, onClosed]);

  if (!visible || !rect) return null;
  return <DesktopMenuOverlay {...props} rect={rect} />;
}

function DesktopMenuOverlay(props: Props & { rect: BubbleRect }) {
  const { rect, actions, quickEmojis, hideReactions, onClose } = props;
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const items: ActionMenuItem[] = actions.map((action) => ({
    key: action.key,
    title: action.label,
    icon: action.icon,
    tone: action.destructive ? 'danger' : 'default',
    separatorBefore: action.destructive,
    onPress: action.onPress,
  }));
  const margin = spacing.md;
  const safeLeft = insets.left + margin;
  const safeRight = width - insets.right - margin;
  const pill = pillMetrics(quickEmojis.length);
  const pillWidth = Math.min(pill.width, safeRight - safeLeft);
  const showPill = !hideReactions && pillWidth >= pill.minWidth;
  const menuWidth = ACTION_MENU_METRICS.pointer.width;
  const fullHeight = actionMenuHeight(items, 'pointer');
  const { menuLeft, menuTop, menuHeight, pillLeft, pillTop } = placeDesktopMessageActionMenu({
    anchor: rect.pointer ?? { x: rect.x, y: rect.y + rect.height },
    safeLeft,
    safeRight,
    safeTop: insets.top + margin,
    safeBottom: height - insets.bottom - margin,
    menuWidth,
    menuHeight: fullHeight,
    pillWidth,
    pillHeight: pill.height,
    showPill,
    gap: 10,
    stackedGap: spacing.xs,
  });

  // Test the union so moving between children never dismisses the menu.
  const insideCluster = useEffectEvent(({ clientX, clientY }: PointerEvent) => {
    function inside(x: number, y: number, w: number, h: number) {
      return (
        clientX >= x - ELECTRON_HOVER_SLACK &&
        clientX <= x + w + ELECTRON_HOVER_SLACK &&
        clientY >= y - ELECTRON_HOVER_SLACK &&
        clientY <= y + h + ELECTRON_HOVER_SLACK
      );
    }
    return (
      inside(rect.x, rect.y, rect.width, rect.height) ||
      inside(menuLeft, menuTop, menuWidth, menuHeight) ||
      (showPill && inside(pillLeft, pillTop, pillWidth, pill.height))
    );
  });
  const dismiss = useEffectEvent(onClose);
  useEffect(() => {
    const group = new ElectronHoverGroup(ELECTRON_HOVER_CLOSE_DELAY_MS, () => dismiss());
    function move(event: PointerEvent) {
      if (insideCluster(event)) group.enter('cluster');
      else group.leave('cluster');
    }
    window.addEventListener('pointermove', move, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      group.reset();
    };
  }, []);

  return (
    <Modal visible transparent statusBarTranslucent onRequestClose={onClose}>
      <Pressable
        accessible={false}
        tabIndex={-1}
        style={[StyleSheet.absoluteFill, { outlineWidth: 0 }]}
        onPress={onClose}
      />
      {showPill ? (
        <View style={{ position: 'absolute', top: pillTop, left: pillLeft, width: pillWidth }}>
          <QuickReactions {...props} />
        </View>
      ) : null}
      <View style={{ position: 'absolute', top: menuTop, left: menuLeft }}>
        <ActionMenuPanel
          density="pointer"
          items={items}
          scrollableHeight={
            menuHeight < fullHeight ? Math.max(0, menuHeight - actionMenuChromeHeight()) : undefined
          }
        />
      </View>
    </Modal>
  );
}

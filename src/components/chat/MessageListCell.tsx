import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from 'react';
import { StyleSheet, View, type FlatListProps, type LayoutChangeEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { spacing, typography, uiDensity } from '@/theme';
import { messageSendTiming } from '@/theme/motion';
import {
  ImageVisibilityContext,
  ImageVisibilityStoreContext,
} from '@/components/common/VisibilityAwareImage';
import { IS_ELECTRON } from '@/lib/platform';
import { BUBBLE_PADDING_VERTICAL } from './bubble-layout';
import type { ListItem } from './message-list-data';
import { MessageCellFrameContext } from './message-row-layout';
import { MESSAGE_CELL_DATA_KEY } from './message-scroll-layout';

export const MessageSendLayoutContext = createContext<RefObject<string | null> | null>(null);

type Props = ComponentProps<NonNullable<FlatListProps<ListItem>['CellRendererComponent']>>;

// The composer already leaves space above its visible controls.
export const messageTailPadding = Math.max(0, spacing.sm - uiDensity.composerPaddingTop);
const composerTextCenter =
  messageTailPadding + uiDensity.composerPaddingTop + uiDensity.composerActionSize / 2;
const messageLineHeight = typography.message.lineHeight;
const bubbleTextCenter = BUBBLE_PADDING_VERTICAL + messageLineHeight / 2;

/** Move from the composer text line into the timeline. */
function SendingMessageRow({
  atTail,
  topGap,
  children,
}: {
  atTail: boolean;
  topGap: number;
  children: ReactNode;
}) {
  const [settled, setSettled] = useState(false);
  const [initialTravel] = useState(() => bubbleTextCenter + topGap - composerTextCenter);
  const measuredHeight = useRef(0);
  // Start with no occupied height, even if the composer line overlaps the tail.
  const travel = useSharedValue<number | null>(Math.min(0, initialTravel));
  const revealStyle = useAnimatedStyle(() => ({
    height: travel.value == null ? 'auto' : Math.max(0, travel.value),
  }));

  // Measure at natural height even when the row occupies no space.
  const contentStyle = useAnimatedStyle(() => {
    const current = travel.value;
    if (current == null) return { position: 'relative', transform: [{ translateY: 0 }] };

    // Ease a compact composer's overlap out over the first line of expansion.
    const overlap =
      Math.max(0, initialTravel) * Math.max(0, 1 - Math.max(0, current) / messageLineHeight);
    return { position: 'absolute', transform: [{ translateY: Math.max(0, -current) - overlap }] };
  });

  function onContentLayout({ nativeEvent }: LayoutChangeEvent) {
    const { height } = nativeEvent.layout;
    if (height <= 0 || height === measuredHeight.current) return;
    measuredHeight.current = height;

    scheduleOnUI(() => {
      'worklet';
      // A width change can rewrap the bubble while the row is opening.
      if (travel.value == null) return;
      travel.value = withTiming(height, messageSendTiming, (finished) => {
        if (!finished) return;
        travel.value = null;
        scheduleOnRN(setSettled, true);
      });
    });
  }

  return (
    // At the tail, the composer backdrop samples the portion behind it.
    // A newer row can take that space while this one is still opening.
    <Animated.View
      style={[revealStyle, !settled && !atTail && styles.clipped]}
      pointerEvents={settled ? 'auto' : 'none'}
    >
      <Animated.View
        style={[styles.content, contentStyle]}
        onLayout={settled ? undefined : onContentLayout}
      >
        {children}
      </Animated.View>
    </Animated.View>
  );
}

export function MessageSendBubble({
  id,
  atTail,
  topGap,
  children,
}: {
  id: string;
  atTail: boolean;
  topGap: number;
  children: ReactNode;
}) {
  const sendLayout = useContext(MessageSendLayoutContext);
  const [sending] = useState(() => sendLayout?.current === id);
  useLayoutEffect(() => {
    if (sending && sendLayout?.current === id) sendLayout.current = null;
  }, [id, sendLayout, sending]);

  return sending ? (
    <SendingMessageRow atTail={atTail} topGap={topGap}>
      {children}
    </SendingMessageRow>
  ) : (
    children
  );
}

/** Preserve FlatList measurement and Electron row identity. */
export function MessageListCell({
  cellKey,
  item,
  children,
  style,
  onLayout,
  onFocusCapture,
}: Props) {
  const frameReporter = useContext(MessageCellFrameContext);
  const timedMessage =
    item.kind === 'message' &&
    item.message.disappearAfterSeconds != null &&
    item.message.expiresAt == null &&
    item.message.senderPubkey !== item.message.accountPubkey &&
    !item.message.deleted;
  const onCellFrame =
    frameReporter && (!frameReporter.timedOnly || timedMessage) ? frameReporter.report : null;
  useLayoutEffect(() => () => onCellFrame?.(cellKey, null), [cellKey, onCellFrame]);
  const store = useContext(ImageVisibilityStoreContext);
  const visibility = useMemo(() => (store ? { store, key: cellKey } : null), [store, cellKey]);
  const identity =
    IS_ELECTRON && item.kind === 'message'
      ? { dataSet: { [MESSAGE_CELL_DATA_KEY]: item.message.id } }
      : {};
  return (
    <View
      style={style}
      onLayout={
        onCellFrame
          ? (event) => {
              const { y, height } = event.nativeEvent.layout;
              onCellFrame(cellKey, { y, height });
              onLayout?.(event);
            }
          : onLayout
      }
      {...{ onFocusCapture }}
      {...identity}
    >
      <ImageVisibilityContext value={visibility}>{children}</ImageVisibilityContext>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { top: 0, width: '100%' },
  clipped: { overflow: 'hidden' },
});

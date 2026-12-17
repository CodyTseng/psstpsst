import { useCallback, useRef, type Ref } from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  ScrollView,
  type ScrollViewProps,
  View,
} from 'react-native';
import type { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import Animated, {
  ReduceMotion,
  type SharedValue,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollOffset,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { spacing, useThemeColors } from '@/theme';
import { indicatorFrame, indicatorInsets } from './scroll-indicator';

type Timeline = {
  top: number;
  bottom: number;
  translation?: SharedValue<number>;
  rowExtra?: SharedValue<number>;
  feedback?: SharedValue<number>;
};

export type PageScrollProps = ScrollViewProps & {
  ref?: Ref<ScrollView>;
  timeline?: Timeline;
  form?: typeof KeyboardAwareScrollView;
  onRefresh?: () => void;
  refreshing?: boolean;
};

function scrollInsets(header: number, timeline?: Timeline, nativeInverted = false) {
  'worklet';
  if (!timeline) return indicatorInsets(header);
  return indicatorInsets(
    timeline.top > 0 ? Math.max(header, timeline.top) : 0,
    timeline.bottom + (timeline.rowExtra?.value ?? 0) + (timeline.feedback?.value ?? 0),
    timeline.translation?.value ?? 0,
    nativeInverted,
  );
}

export function TimelineScroll({
  header,
  timeline,
  ...props
}: PageScrollProps & { header: number }) {
  const animatedProps = useAnimatedProps(() => ({
    scrollIndicatorInsets: scrollInsets(header, timeline, true),
  }));
  return (
    <Animated.ScrollView
      {...props}
      automaticallyAdjustsScrollIndicatorInsets={false}
      animatedProps={animatedProps}
    />
  );
}

export function AndroidScroll({
  header,
  timeline,
  form: Form,
  ref,
  onContentSizeChange,
  onLayout,
  ...props
}: PageScrollProps & { header: number }) {
  const colors = useThemeColors();
  const scroll = useAnimatedRef<ScrollView>();
  const offset = useScrollOffset(scroll);
  const attach = useCallback(
    (node: ScrollView | null) => {
      scroll(node);
      if (typeof ref === 'function') return ref(node);
      if (ref) ref.current = node;
    },
    [ref, scroll],
  );
  const viewport = useSharedValue(0);
  const content = useSharedValue(0);
  const opacity = useSharedValue(0);
  const inverted = !!timeline;
  useAnimatedReaction(
    () => offset.value,
    (next, prev) => {
      if (prev === null || next === prev) return;
      opacity.value = 1;
      // Preserve the visibility interval even if the system skips the fade.
      opacity.value = withDelay(
        500,
        withTiming(0, { duration: 120, reduceMotion: ReduceMotion.System }),
        ReduceMotion.Never,
      );
    },
  );
  const style = useAnimatedStyle(() => {
    const { top, bottom } = scrollInsets(header, timeline);
    // The list flips its own coordinate space. The sibling thumb does not.
    const frame = indicatorFrame(
      viewport.value,
      content.value,
      offset.value,
      top,
      bottom,
      inverted,
    );
    return {
      height: frame.height,
      transform: [{ translateY: frame.translateY }],
      opacity: opacity.value,
    };
  });
  const callbacks: ScrollViewProps = {
    showsVerticalScrollIndicator: false,
    onLayout: (event) => {
      viewport.set(event.nativeEvent.layout.height);
      onLayout?.(event);
    },
    onContentSizeChange: (width, height) => {
      content.set(height);
      onContentSizeChange?.(width, height);
    },
  };
  // Android throttles scroll events before Reanimated sees them. Keep the
  // thumb on the native cadence and sample only FlatList's JS work.
  const lastSample = useRef<{ time: number; y: number; content: number; viewport: number } | null>(
    null,
  );
  const { onScroll, scrollEventThrottle } = props;
  if (timeline && scrollEventThrottle != null && scrollEventThrottle > 16) {
    callbacks.scrollEventThrottle = 16;
    const sample = (event: NativeSyntheticEvent<NativeScrollEvent>, settled: boolean) => {
      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const previous = lastSample.current;
      if (
        previous &&
        previous.content === contentSize.height &&
        previous.viewport === layoutMeasurement.height
      ) {
        // FlatList only updates visible rows on scroll. Flush a missed final
        // position before the list handles drag or animation end.
        if (settled) {
          if (previous.y === contentOffset.y) return;
        } else if (
          event.timeStamp - previous.time < scrollEventThrottle &&
          contentOffset.y > 0 &&
          contentOffset.y + layoutMeasurement.height < contentSize.height
        ) {
          return;
        }
      }
      lastSample.current = {
        time: event.timeStamp,
        y: contentOffset.y,
        content: contentSize.height,
        viewport: layoutMeasurement.height,
      };
      onScroll?.(event);
    };
    callbacks.onScroll = (event) => sample(event, false);
    callbacks.onScrollEndDrag = (event) => {
      sample(event, true);
      props.onScrollEndDrag?.(event);
    };
    callbacks.onMomentumScrollEnd = (event) => {
      sample(event, true);
      props.onMomentumScrollEnd?.(event);
    };
  }
  return (
    <View style={{ flex: 1 }}>
      {Form ? (
        <Form {...props} {...callbacks} ref={attach} bottomOffset={spacing['2xl']} />
      ) : (
        <ScrollView {...props} {...callbacks} ref={attach} />
      )}
      <Animated.View
        accessible={false}
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 0,
            end: spacing.xs / 2,
            width: spacing.xs,
            borderRadius: spacing.xs,
            backgroundColor: colors.textMuted,
          },
          style,
        ]}
      />
    </View>
  );
}

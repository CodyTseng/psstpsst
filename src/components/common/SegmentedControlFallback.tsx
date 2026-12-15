import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, type StyleProp, View, type ViewStyle } from 'react-native';

import {
  InteractivePressable as Pressable,
  isInteractiveHovered,
} from '@/components/common/InteractivePressable';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useLanguageDirection } from '@/i18n/direction';
import { IS_ELECTRON } from '@/lib/platform';
import { usesOpaqueFloatingMaterial } from '@/theme/floating-material';
import { radius, spacing, uiDensity, useEffectiveColorScheme, useThemeColors } from '@/theme';
import { segmentedControlPalette } from '@/theme/palette';
import { tabSelectionTiming } from '@/theme/tab-selection-motion';

import { AppText } from './AppText';
import { FloatingMaterial } from './FloatingMaterialFallback';

type Option<T extends string> = {
  value: T;
  label: string;
};

export type SegmentedControlProps<T extends string> = {
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  /** Shrink-wrap the control and size each tab from its label. */
  compact?: boolean;
  /** Give the native track a theme surface when it floats over detailed content. */
  overContent?: boolean;
  /** Width available to the native host when embedded in measured chrome. */
  availableWidth?: number;
  /** For the custom indicator, defer expensive page changes until it settles. */
  deferChange?: boolean;
  style?: StyleProp<ViewStyle>;
};

type TabLayout = {
  x: number;
  width: number;
};

type PendingTransition<T extends string> = {
  from: T;
  to: T;
  commit: boolean;
};

const TRACK_INSET = 4;

/** A two-or-three-way local mode switch with full-width and compact layouts. */
export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  compact = false,
  availableWidth,
  deferChange = true,
  style,
}: SegmentedControlProps<T>) {
  const c = useThemeColors();
  const scheme = useEffectiveColorScheme();
  const colors = segmentedControlPalette[scheme];
  const usesFloatingTrack = usesOpaqueFloatingMaterial();
  const inactiveLabel = usesFloatingTrack ? c.textMuted : colors.inactiveLabel;
  const direction = useLanguageDirection();
  const compactLabelSpace = [styles.compactLabelSpace, IS_ELECTRON && styles.desktopLabelSpace];
  const [visualValue, setVisualValue] = useState(value);
  const visualValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const tabLayoutsRef = useRef<Record<string, TabLayout>>({});
  const pendingTransitionRef = useRef<PendingTransition<T> | null>(null);
  const indicatorGeometry = useSharedValue<[number, number]>([0, 0]);
  const indicatorOpacity = useSharedValue(0);
  const hasPositionedIndicator = useRef(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const commitSelection = useCallback((nextValue: T) => {
    // A newer tap may have cancelled this transition just as its UI-thread
    // completion crossed back to JS. Only the latest visual target may commit.
    if (visualValueRef.current === nextValue) {
      onChangeRef.current(nextValue);
    }
  }, []);

  const placeIndicator = useCallback(
    (layout: TabLayout) => {
      indicatorGeometry.set([layout.x, layout.width]);
      indicatorOpacity.set(1);
      hasPositionedIndicator.current = true;
    },
    [indicatorGeometry, indicatorOpacity],
  );

  const animateIndicator = useCallback(
    (nextValue: T, layout: TabLayout, commit: boolean) => {
      // Position and width live in one vector so they share one animation clock
      // and cannot drift a frame apart.
      indicatorGeometry.set(
        withTiming<[number, number]>([layout.x, layout.width], tabSelectionTiming, (finished) => {
          if (finished && commit) runOnJS(commitSelection)(nextValue);
        }),
      );
    },
    [commitSelection, indicatorGeometry],
  );

  const startTransition = useCallback(
    (from: T, to: T, commit: boolean) => {
      if (!hasPositionedIndicator.current) {
        const sourceLayout = tabLayoutsRef.current[from];
        if (sourceLayout) placeIndicator(sourceLayout);
      }

      const targetLayout = tabLayoutsRef.current[to];
      if (!hasPositionedIndicator.current || !targetLayout) {
        pendingTransitionRef.current = { from, to, commit };
        return;
      }

      pendingTransitionRef.current = null;
      animateIndicator(to, targetLayout, commit);
    },
    [animateIndicator, placeIndicator],
  );

  // A parent may change the controlled value without a tab press. Keep the
  // visual target in sync, but do not call the parent's handler back.
  useEffect(() => {
    if (visualValueRef.current === value) return;
    const previous = visualValueRef.current;
    visualValueRef.current = value;
    setVisualValue(value);
    startTransition(previous, value, false);
  }, [startTransition, value]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: indicatorOpacity.value,
    width: indicatorGeometry.value[1],
    transform: [{ translateX: indicatorGeometry.value[0] }],
  }));

  return (
    <View
      accessibilityRole="tablist"
      style={[
        {
          direction,
          height: uiDensity.segmentedControlHeight,
          padding: TRACK_INSET,
          flexDirection: 'row',
          gap: spacing.xs,
          alignSelf: compact ? 'center' : undefined,
          maxWidth: compact ? (availableWidth ?? '100%') : undefined,
          borderRadius: radius.full,
          backgroundColor: usesFloatingTrack ? undefined : colors.track,
        },
        style,
      ]}
    >
      {usesFloatingTrack ? <FloatingMaterial cornerRadius={radius.full} /> : null}
      <Animated.View
        style={[
          {
            position: 'absolute',
            top: TRACK_INSET,
            bottom: TRACK_INSET,
            left: 0,
            borderRadius: radius.full,
            backgroundColor: usesFloatingTrack ? c.insetFill : colors.selection,
          },
          indicatorStyle,
          { pointerEvents: 'none' },
        ]}
      />
      {options.map((option) => {
        const selected = option.value === visualValue;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            aria-selected={selected}
            fallbackHoverOpacity={!usesFloatingTrack}
            onPress={() => {
              if (option.value === visualValueRef.current) return;
              const previous = visualValueRef.current;
              visualValueRef.current = option.value;
              setVisualValue(option.value);
              // Defer expensive page swaps until the indicator settles.
              // Small form fields can commit immediately without waiting for motion.
              startTransition(previous, option.value, deferChange);
              if (!deferChange) commitSelection(option.value);
            }}
            onLayout={({ nativeEvent: { layout } }) => {
              const nextLayout = { x: layout.x, width: layout.width };
              const previousLayout = tabLayoutsRef.current[option.value];
              if (previousLayout?.x === nextLayout.x && previousLayout.width === nextLayout.width) {
                return;
              }
              tabLayoutsRef.current[option.value] = nextLayout;

              const pending = pendingTransitionRef.current;
              if (pending) {
                startTransition(pending.from, pending.to, pending.commit);
                return;
              }

              if (option.value !== visualValueRef.current) return;
              if (!hasPositionedIndicator.current) {
                // Initial selection is placed during layout, before any tap, so
                // the first actual change always has a real animation origin.
                placeIndicator(nextLayout);
              } else {
                animateIndicator(option.value, nextLayout, false);
              }
            }}
            style={{
              flex: compact ? undefined : 1,
              flexShrink: compact ? 1 : undefined,
              minWidth: compact ? 0 : undefined,
              flexDirection: compact ? 'row' : undefined,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.full,
              backgroundColor: 'transparent',
              zIndex: 1,
            }}
          >
            {(state) => (
              <>
                {usesFloatingTrack && !selected && isInteractiveHovered(state) ? (
                  <View style={[styles.hover, { backgroundColor: c.insetFill }]} />
                ) : null}
                {compact ? <View style={compactLabelSpace} /> : null}
                <AppText
                  variant="body"
                  weight="medium"
                  align="center"
                  numberOfLines={compact ? 1 : undefined}
                  style={[
                    { color: selected ? c.text : inactiveLabel },
                    compact && styles.compactLabel,
                  ]}
                >
                  {option.label}
                </AppText>
                {compact ? <View style={compactLabelSpace} /> : null}
              </>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  hover: {
    ...StyleSheet.absoluteFill,
    borderRadius: radius.full,
    opacity: 0.5,
    pointerEvents: 'none',
  },
  compactLabelSpace: { width: spacing.lg, flexShrink: 1 },
  desktopLabelSpace: { width: spacing.md },
  compactLabel: { maxWidth: '100%', flexShrink: 0 },
});

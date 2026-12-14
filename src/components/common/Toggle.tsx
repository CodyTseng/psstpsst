import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import Animated, {
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useIsRTL } from '@/i18n/direction';
import { radius, uiDensity, useThemeColors } from '@/theme';

import { FloatingMaterial } from './FloatingMaterial';

export type ToggleProps = {
  value: boolean;
  disabled?: boolean;
} & (
  | { onValueChange: (value: boolean) => void; accessibilityLabel: string }
  /** The parent row owns both interaction and the accessible name. */
  | { onValueChange?: undefined; accessibilityLabel?: never }
);

// Keep the custom track centred independently of Android SwitchCompat font metrics.
const PAD = 2;
const TRACK_W = uiDensity.toggleTrackWidth;
const TRACK_H = uiDensity.toggleTrackHeight;
const THUMB = TRACK_H - PAD * 2;
const TRAVEL = TRACK_W - THUMB - PAD * 2;

/**
 * The single on/off control (DESIGN §8): a self-drawn switch so the track
 * stays vertically centered in any row. The switch uses one floating track
 * with an accent fill when on and a solid, contrasting thumb.
 * Use it as a {@link ListRow} `trailing` accessory for a boolean setting row
 * (normally the switch is the target). A tappable switch row owns accessibility
 * and pointer input, with this accessory hidden from both. Don't hand-roll a switch
 * elsewhere; route every toggle through this so they read identically.
 */
export function Toggle({ value, onValueChange, disabled, accessibilityLabel }: ToggleProps) {
  const c = useThemeColors();
  const isRTL = useIsRTL();
  const progress = useSharedValue(value ? 1 : 0);

  // Drive the animation from the controlled prop — JS stays the source of truth.
  useEffect(() => {
    progress.value = withTiming(value ? 1 : 0, { duration: 180 });
  }, [value, progress]);

  const accentStyle = useAnimatedStyle(() => ({
    opacity: progress.value * (disabled ? 0.44 : 0.88),
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(progress.value, [0, 1], [c.text, c.accentForeground]),
    transform: [{ translateX: interpolate(progress.value, [0, 1], [0, isRTL ? -TRAVEL : TRAVEL]) }],
  }));

  const track = (
    <View
      style={{
        width: TRACK_W,
        height: TRACK_H,
        borderRadius: radius.full,
        padding: PAD,
        direction: isRTL ? 'rtl' : 'ltr',
      }}
    >
      <FloatingMaterial />
      <Animated.View
        pointerEvents="none"
        style={[styles.trackAccent, { backgroundColor: c.accent }, accentStyle]}
      />
      <Animated.View
        style={[
          {
            width: THUMB,
            height: THUMB,
            borderRadius: radius.full,
            opacity: disabled ? 0.5 : 1,
          },
          thumbStyle,
        ]}
      />
    </View>
  );
  if (!onValueChange) {
    return (
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {track}
      </View>
    );
  }

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      aria-checked={value}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={() => onValueChange(!value)}
    >
      {track}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  trackAccent: {
    ...StyleSheet.absoluteFill,
    top: 1,
    bottom: 1,
    left: 1,
    right: 1,
    borderRadius: radius.full,
  },
});

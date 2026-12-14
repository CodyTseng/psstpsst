import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { radius, spacing } from '@/theme';

import { AppText } from './AppText';
import { InteractionOverlay } from './InteractionOverlay';

export const SWIPE_ACTION_WIDTH = 80;

/** Paint the inset contour without reducing the swipe slot or hit target. */
export function SwipeActionSurface({ color, pressed }: { color: string; pressed: boolean }) {
  return (
    <View style={[styles.insetSurface, { backgroundColor: color }]}>
      {pressed ? <InteractionOverlay borderRadius={radius.full} /> : null}
    </View>
  );
}

/** Fixed-width icon-over-label action shared by swipeable list rows. */
export function SwipeAction({
  onPress,
  icon,
  label,
  color,
  bgRest,
  inset = false,
  disabled = false,
}: {
  onPress: () => void;
  icon: ReactNode;
  label: string;
  color: string;
  bgRest: string;
  inset?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      aria-hidden={disabled || undefined}
      accessibilityElementsHidden={disabled}
      importantForAccessibility={disabled ? 'no-hide-descendants' : 'auto'}
      accessibilityRole="button"
      accessibilityLabel={label}
      fallbackHoverOpacity={false}
      style={{
        width: SWIPE_ACTION_WIDTH,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: inset ? undefined : bgRest,
        paddingHorizontal: inset ? spacing.sm : 0,
      }}
    >
      {({ pressed }) => (
        <>
          {inset ? (
            <SwipeActionSurface color={bgRest} pressed={pressed} />
          ) : pressed ? (
            <InteractionOverlay />
          ) : null}
          <View style={styles.content}>
            {icon}
            <AppText
              variant="caption"
              weight="medium"
              align="center"
              numberOfLines={1}
              style={{ color }}
            >
              {label}
            </AppText>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {
    position: 'relative',
    maxWidth: '100%',
    alignItems: 'center',
    gap: spacing.xs,
  },
  insetSurface: {
    position: 'absolute',
    start: spacing.xs,
    end: spacing.xs,
    top: spacing.sm,
    bottom: spacing.sm,
    borderRadius: radius.full,
    pointerEvents: 'none',
  },
});

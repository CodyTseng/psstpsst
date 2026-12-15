import { useWindowLayout } from '@/hooks/use-window-layout';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { DisplayDivision } from '@/platform/display-division';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useIsRTL } from '@/i18n/direction';
import { IS_ELECTRON } from '@/lib/platform';
import { spacing } from '@/theme';

// Center both actions on the same axis as the native rail buttons. Use the
// physical safe edge when the system and the app use different directions.
export function useMediaOverlayLayout() {
  const { edge } = useWindowLayout();
  const insets = useSafeAreaInsets();
  const rtl = useIsRTL();
  const side = Math.max(insets.left ?? 0, insets.right ?? 0);
  const start = side ? insets.left > insets.right !== rtl : edge === 'leading';
  const rail = edge
    ? { side: start ? 'start' : 'end', width: Math.max(side, spacing['3xl'] + spacing.xl * 2) }
    : null;
  return { rail, side, top: IS_ELECTRON ? 0 : insets.top, bottom: insets.bottom + spacing.xl };
}

// A native modal covers the navigation controller and its rail. Keep modal
// controls in the same column, below this window's own clock and camera.
export function MediaOverlayRail({
  rail,
  children,
}: {
  rail: NonNullable<ReturnType<typeof useMediaOverlayLayout>['rail']>;
  children: ReactNode;
}) {
  const [clockHeight, setClockHeight] = useState(0);
  return (
    <>
      {DisplayDivision ? (
        <DisplayDivision
          key={rail.side}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
          onCornerChange={({ nativeEvent }) => setClockHeight(nativeEvent.height)}
        />
      ) : null}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          [rail.side]: 0,
          width: rail.width,
          top: clockHeight || rail.width * 2,
          alignItems: 'center',
          gap: spacing.md,
        }}
      >
        {children}
      </View>
    </>
  );
}

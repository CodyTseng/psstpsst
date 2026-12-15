import type { ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';

/** Center within the window, or between the actions for a crowded status row. */
export function CenteredHeaderTitle({
  sideInset,
  interactive = false,
  onContentLayout,
  children,
}: {
  sideInset: number | { start: number; end: number };
  interactive?: boolean;
  children: ReactNode;
  onContentLayout?: (event: LayoutChangeEvent) => void;
}) {
  const { start, end } =
    typeof sideInset === 'number' ? { start: sideInset, end: sideInset } : sideInset;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        interactive ? styles.passThrough : styles.nonInteractive,
        { flexDirection: 'row', alignItems: 'center' },
      ]}
    >
      <View style={{ pointerEvents: 'none', width: start, flexShrink: 1 }} />
      <View
        onLayout={onContentLayout}
        style={[
          styles.passThrough,
          { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center' },
        ]}
      >
        {children}
      </View>
      <View style={{ pointerEvents: 'none', width: end, flexShrink: 1 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  passThrough: { pointerEvents: 'box-none' },
  nonInteractive: { pointerEvents: 'none' },
});

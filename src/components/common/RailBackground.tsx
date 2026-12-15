import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const RailBackground = createContext<{ marginLeft: number; marginRight: number } | undefined>(
  undefined,
);

/** Extend passive, full-width layers only. The native rail still owns touches. */
export function RailBackgroundProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const edge = useVerticalBarEdgeIOS();
  const { left, right } = useSafeAreaInsets();
  const margins = useMemo(
    () =>
      enabled && edge && (left || right) ? { marginLeft: -left, marginRight: -right } : undefined,
    [enabled, edge, left, right],
  );
  return <RailBackground.Provider value={margins}>{children}</RailBackground.Provider>;
}

export function useRailBackground() {
  return useContext(RailBackground);
}

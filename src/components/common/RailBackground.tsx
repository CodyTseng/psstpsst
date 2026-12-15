import { useWindowLayout } from '@/hooks/use-window-layout';
import { useIsRTL } from '@/i18n/direction';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const RailBackground = createContext<{ marginStart: number; marginEnd: number } | undefined>(
  undefined,
);

/** Single-pane artwork and keyboard trays can extend beneath the system controls. */
export function RailBackgroundProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  const { edge } = useWindowLayout();
  const rtl = useIsRTL();
  const { left, right } = useSafeAreaInsets();
  const margins = useMemo(
    () =>
      enabled && edge && (left || right)
        ? { marginStart: -(rtl ? right : left), marginEnd: -(rtl ? left : right) }
        : undefined,
    [enabled, edge, left, right, rtl],
  );
  return <RailBackground.Provider value={margins}>{children}</RailBackground.Provider>;
}

export function useRailBackground() {
  return useContext(RailBackground);
}

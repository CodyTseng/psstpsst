import { createContext, useContext } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { iosDensity } from '@/theme/layout';
import { spacing } from '@/theme/spacing';

const rowPadding = (iosDensity.headerHeight - iosDensity.headerActionSize) / 2;

// A native tab scene may add its own top margin. Both panes should align
// against the same window safe area when the system bars are vertical.
export const RailWindowTop = createContext<number | null>(null);

export const HeaderCorner = createContext({ start: 0, end: 0, height: 0 });

// Keep the first content row below the entire status area, even when the
// controls fit alongside it. All other windows use the normal top inset.
export function useHeaderLayout() {
  const { start, end, height } = useContext(HeaderCorner);
  const inset = useHeaderTopInset();
  // The status controls sit toward the lower edge of their reserved rect.
  // Match the row's inner padding below it, even with a taller status area.
  const bottom = height ? Math.min(rowPadding, inset / 2) : 0;
  return { start, end, top: inset - bottom, bottom };
}

export function useHeaderTopInset() {
  const { height } = useContext(HeaderCorner);
  const { top } = useSafeAreaInsets();
  const windowTop = useContext(RailWindowTop);
  if (height) return height - iosDensity.headerHeight;
  if (windowTop === null) return top;
  return Math.max(windowTop, spacing.lg - rowPadding);
}

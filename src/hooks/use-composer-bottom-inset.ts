import { createContext, useContext } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { IS_IOS } from '@/lib/platform';

export const WideRailContext = createContext(false);

/** The timeline and every composer variant must reserve the same resting gap. */
export function useComposerBottomInset() {
  const { bottom } = useSafeAreaInsets();
  return getComposerBottomInset(bottom, IS_IOS, useContext(WideRailContext));
}

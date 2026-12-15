import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { NativeSyntheticEvent, ViewProps } from 'react-native';

import { IS_IOS } from '@/lib/platform';

export type Division = { center: number; width: number };

export type Corner = { left: number; right: number; height: number };

type Props = ViewProps & {
  onCornerChange?: (event: NativeSyntheticEvent<Corner>) => void;
  onDivisionChange?: (event: NativeSyntheticEvent<Division>) => void;
};

export const DisplayDivision =
  IS_IOS && requireOptionalNativeModule('ExpoDisplayDivision')
    ? requireNativeViewManager<Props>('ExpoDisplayDivision')
    : null;

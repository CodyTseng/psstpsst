import { Color } from 'expo-router';

import { useEffectiveColorScheme, useThemeColors } from '@/theme';
import { useAppSystemColorScheme } from './effective-color-scheme';

export function useFloatingSeparatorColor() {
  const colors = useThemeColors();
  const effectiveScheme = useEffectiveColorScheme();
  const scheme = colors.materialColorScheme ?? effectiveScheme;
  const systemScheme = useAppSystemColorScheme();

  // UIKit resolves the color against the OS appearance of the React Native view.
  if (scheme === systemScheme) return Color.ios.separator;

  return scheme === 'dark' ? 'rgba(84, 84, 88, 0.60)' : 'rgba(60, 60, 67, 0.29)';
}

import { Color } from 'expo-router';

import { useEffectiveColorScheme, useThemeColors } from '@/theme';
import { MATERIAL_TONES } from './palette';
import { useAppSystemColorScheme } from './effective-color-scheme';

export function useFloatingSeparatorColor() {
  const colors = useThemeColors();
  const effectiveScheme = useEffectiveColorScheme();
  const scheme = colors.materialColorScheme ?? effectiveScheme;
  const systemScheme = useAppSystemColorScheme();

  // UIKit resolves the color against the OS appearance of the React Native view.
  if (scheme === systemScheme) return Color.ios.separator;

  return MATERIAL_TONES[scheme].glassSeparator;
}

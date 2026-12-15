import { useEffectiveColorScheme, useThemeColors } from '@/theme';
import { MATERIAL_TONES } from './palette';

export function useFloatingSeparatorColor() {
  const colors = useThemeColors();
  const scheme = useEffectiveColorScheme();
  return MATERIAL_TONES[colors.materialColorScheme ?? scheme].separator;
}

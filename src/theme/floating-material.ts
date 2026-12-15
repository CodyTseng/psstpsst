import { IS_ANDROID, IS_ELECTRON } from '@/lib/platform';
import { useEffectiveColorScheme, useThemeColors } from '@/theme';
import { accentTextOnSurface } from './accents';
import { MATERIAL_TONES } from './palette';

/** The opaque floating surface shares its palette and control insets across hosts. */
export function usesOpaqueFloatingMaterial() {
  return IS_ANDROID || IS_ELECTRON;
}

export function useFloatingMaterialBackdropColor() {
  const scheme = useEffectiveColorScheme();
  const c = useThemeColors();
  return usesOpaqueFloatingMaterial()
    ? MATERIAL_TONES[c.materialColorScheme ?? scheme].fill
    : (c.floatingBackdrop ?? c.surfaceElevated);
}

/** Also works for icons created by the page before a sheet renders its children. */
export function useFloatingAccentColor() {
  const c = useThemeColors();
  const backdrop = useFloatingMaterialBackdropColor();
  return accentTextOnSurface(c.accent, backdrop);
}

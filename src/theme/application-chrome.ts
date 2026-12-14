import type { PageAppearance } from '@/lib/page-appearance';
import { darkPalette, lightPalette, type ThemeColors } from './palette';

const documentForeground = { light: '#000000', dark: '#ffffff' } as const;

/** A document may color runtime chrome without recoloring trusted host overlays. */
export function applicationChromeColors(
  host: ThemeColors,
  appearance?: PageAppearance,
): ThemeColors {
  if (!appearance) return host;
  const scheme = appearance.dark ? 'dark' : 'light';
  const palette = appearance.dark ? darkPalette : lightPalette;
  const text = documentForeground[scheme];
  return {
    ...host,
    materialColorScheme: scheme,
    background: appearance.background,
    surfaceMuted: appearance.background,
    surfaceElevated: palette.surfaceElevated,
    border: palette.border,
    text,
    // Disabled chrome controls apply their own opacity to this foreground.
    textMuted: text,
    interactionOverlay: palette.interactionOverlay,
  };
}

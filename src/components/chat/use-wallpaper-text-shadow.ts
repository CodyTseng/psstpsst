import { Platform, type TextStyle } from 'react-native';

import { useThemeColors } from '@/theme';

export function useWallpaperTextShadow(overWallpaper = false): TextStyle | undefined {
  const { background } = useThemeColors();
  if (!overWallpaper) return undefined;
  if (Platform.OS === 'web') {
    return { textShadow: `0 0 1px ${background}, 0 0 3px ${background}` } as TextStyle;
  }
  return {
    textShadowColor: background,
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 2,
  };
}

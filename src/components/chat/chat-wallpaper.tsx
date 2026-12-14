import { Image } from 'expo-image';
import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useChatWallpaper } from '@/hooks/use-chat-wallpaper';
import type {
  WallpaperEffects,
  WallpaperScope,
} from '@/services/preferences/chat-wallpaper.service';
import { useThemeColors } from '@/theme';

/** One stationary image behind the timeline, independent of list cells and composer state. */
export const ChatWallpaper = memo(function ChatWallpaper(scope: WallpaperScope) {
  const wallpaper = useChatWallpaper(scope);
  return wallpaper ? <WallpaperCanvas {...wallpaper} /> : null;
});

// Unedited legacy choices retain their theme-dependent veil. The slider's midpoint is the original image.
export function WallpaperCanvas({ uri, effects }: { uri: string; effects: WallpaperEffects }) {
  const c = useThemeColors();
  const source = useMemo(() => ({ uri }), [uri]);
  const { brightness, blurred } = effects;
  const tint =
    brightness === undefined
      ? { backgroundColor: c.background, opacity: 0.7 }
      : {
          backgroundColor: brightness < 50 ? c.lightboxBackdrop : c.onOverlay,
          opacity: Math.abs(brightness - 50) * 0.016,
        };
  return (
    <View
      accessible={false}
      style={[StyleSheet.absoluteFill, { pointerEvents: 'none', overflow: 'hidden' }]}
    >
      <Image
        source={source}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        recyclingKey={uri}
        blurRadius={blurred ? 16 : 0}
      />
      <View style={[StyleSheet.absoluteFill, tint]} />
    </View>
  );
}

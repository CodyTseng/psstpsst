import { useCallback, useEffect, useRef, useState } from 'react';
import { PixelRatio, View, type ImageURISource } from 'react-native';
import { captureRef } from 'react-native-view-shot';

import { Avatar } from '@/components/common/Avatar';
import { uiDensity } from '@/theme';

type Props = {
  pubkey: string;
  picture?: string | number | null;
  onCapture: (source: ImageURISource) => void;
};

const size = uiDensity.tabIconSize;

/** Render the shared avatar behind the navigator for use as a native tab image. */
export function NativeTabAvatar({ pubkey, picture, onCapture }: Props) {
  const view = useRef<View>(null);
  const [laidOut, setLaidOut] = useState(false);
  const [artworkRevision, setArtworkRevision] = useState(0);
  const markReady = useCallback(() => setArtworkRevision((revision) => revision + 1), []);

  useEffect(() => {
    if (!laidOut || !artworkRevision) return;
    let active = true;
    const frame = requestAnimationFrame(() => {
      if (!view.current) return;
      void captureRef(view.current, { format: 'png', result: 'data-uri' }).then(
        (uri) => {
          if (active) onCapture({ uri, width: size, height: size, scale: PixelRatio.get() });
        },
        () => {
          /* Keep the placeholder if native capture is unavailable. */
        },
      );
    });
    return () => {
      active = false;
      cancelAnimationFrame(frame);
    };
  }, [artworkRevision, laidOut, onCapture]);

  return (
    <View
      ref={view}
      collapsable={false}
      pointerEvents="none"
      accessibilityElementsHidden
      onLayout={() => setLaidOut(true)}
      style={{ position: 'absolute', top: 0, left: 0, width: size, height: size }}
    >
      <Avatar
        pubkey={pubkey}
        picture={picture}
        size={size}
        onArtworkReady={markReady}
        transitionDuration={0}
      />
    </View>
  );
}

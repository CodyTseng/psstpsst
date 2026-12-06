import { StyleSheet, View } from 'react-native';

import { IS_ANDROID, IS_ELECTRON } from '@/lib/platform';
import { spacing, useEffectiveColorScheme, useThemeColors } from '@/theme';

import { FrostedBackdrop } from './FrostedBackdrop';
import { EdgeFade } from './EdgeFade';
import { ChromeEdgeBlur, useChromeEdgeBlurAvailable } from './ChromeEdgeBlur';

type Props = {
  /** Use the page tint without blur. */
  frosted?: boolean;
  /** Fixed edge this chrome occludes for Electron overlay scrollbars. */
  scrollbarOcclusion?: 'top' | 'bottom';
  /** Distance over which a floating row blends into its scrolling content. */
  floatingFadeHeight?: number;
};

/**
 * The shared backdrop for persistent app chrome. Floating rows blur the
 * content progressively, with a separate tint for control legibility.
 */
export function ChromeBackdrop({
  frosted = true,
  scrollbarOcclusion,
  floatingFadeHeight,
}: Props) {
  const c = useThemeColors();
  const blurAvailable = useChromeEdgeBlurAvailable();
  const canBlur = frosted && blurAvailable;
  const scheme = useEffectiveColorScheme();
  const blurTint = IS_ANDROID || scheme === 'dark' ? 'denseBlurTint' : 'blurTint';
  const topExtension = canBlur ? spacing.sm : 0;
  const topFadeHeight = (floatingFadeHeight ?? 0) + topExtension;
  const electronOcclusionProps =
    IS_ELECTRON && scrollbarOcclusion
      ? {
          dataSet: {
            psstpsstScrollbarOcclusion: scrollbarOcclusion,
          },
        }
      : {};

  return (
    <View
      style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}
      {...electronOcclusionProps}
    >
      {floatingFadeHeight !== undefined && scrollbarOcclusion === 'bottom' ? (
        <>
          {canBlur ? (
            <View style={{ height: floatingFadeHeight, maxHeight: '100%' }}>
              <ChromeEdgeBlur edge="bottom" height={floatingFadeHeight} />
            </View>
          ) : null}
          <EdgeFade edge="bottom" color={c.background} height={floatingFadeHeight}
            profile={canBlur ? blurTint : 'floatingChrome'} fillBelow />
        </>
      ) : floatingFadeHeight !== undefined && scrollbarOcclusion === 'top' ? (
        <View style={[StyleSheet.absoluteFill, { bottom: -topExtension }]}>
          <View style={{ flex: 1, backgroundColor: c.background }} />
          <View style={{ height: topFadeHeight, maxHeight: '100%' }}>
            {canBlur ? <ChromeEdgeBlur edge="top" height={topFadeHeight} /> : null}
            <EdgeFade edge="top" color={c.background} height={topFadeHeight}
              profile={canBlur ? 'topBlurTint' : 'floatingTopChrome'} />
          </View>
        </View>
      ) : frosted ? (
        <FrostedBackdrop surface="background" />
      ) : (
        <View
          style={[StyleSheet.absoluteFill, { backgroundColor: c.background, pointerEvents: 'none' }]}
        />
      )}
    </View>
  );
}

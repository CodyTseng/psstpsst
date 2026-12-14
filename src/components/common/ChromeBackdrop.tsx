import { StyleSheet, View } from 'react-native';

import { IS_ELECTRON, IS_IOS } from '@/lib/platform';
import { spacing, useThemeColors } from '@/theme';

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
  /** Extra fade below a blurred header. Set to zero if already included in its height. */
  topBlurExtension?: number;
};

/**
 * The shared backdrop for persistent app chrome. Floating rows blur the
 * content progressively, with a separate tint for control legibility.
 */
export function ChromeBackdrop({
  frosted = true,
  scrollbarOcclusion,
  floatingFadeHeight,
  topBlurExtension = IS_IOS ? spacing.lg : spacing.sm,
}: Props) {
  const c = useThemeColors();
  const blurAvailable = useChromeEdgeBlurAvailable();
  const canBlur = frosted && blurAvailable;
  const edge = scrollbarOcclusion;
  const headerFallback = edge === 'top' && !canBlur;
  const extension = edge === 'top' && canBlur ? topBlurExtension : 0;
  const fadeHeight = (floatingFadeHeight ?? 0) + extension;
  const electronOcclusionProps =
    IS_ELECTRON && scrollbarOcclusion
      ? {
          dataSet: {
            psstpsstScrollbarOcclusion: scrollbarOcclusion,
          },
        }
      : {};

  return (
    <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} {...electronOcclusionProps}>
      {floatingFadeHeight !== undefined && edge ? (
        <View style={{ position: 'absolute', left: 0, right: 0, [edge]: 0, height: fadeHeight }}>
          {canBlur ? <ChromeEdgeBlur edge={edge} height={fadeHeight} /> : null}
          <EdgeFade
            edge={edge}
            color={c.background}
            height={fadeHeight}
            profile={headerFallback ? 'headerFallback' : 'blurTint'}
            strength={canBlur ? 0.64 : headerFallback ? 1 : 0.86}
          />
        </View>
      ) : frosted ? (
        <FrostedBackdrop surface="background" />
      ) : (
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: c.background, pointerEvents: 'none' },
          ]}
        />
      )}
    </View>
  );
}

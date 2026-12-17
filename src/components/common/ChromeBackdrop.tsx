import { useContext, useLayoutEffect } from 'react';
import { ReportHeaderFade } from './scroll-indicator';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { IS_ANDROID, IS_ELECTRON, IS_IOS, IS_IPHONE } from '@/lib/platform';
import { spacing, useThemeColors } from '@/theme';

import { useRailBackground } from './RailBackground';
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

function scrollbarProps(edge: Props['scrollbarOcclusion']) {
  return IS_ELECTRON && edge ? { dataSet: { psstpsstScrollbarOcclusion: edge } } : {};
}

/** Tab bars and page actions outside the conversation timeline. */
export function PageFooterBackdrop({ height }: { height: number }) {
  if (IS_ANDROID) return null;
  if (IS_ELECTRON) {
    return (
      <View
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}
        {...scrollbarProps('bottom')}
      />
    );
  }
  return <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={height} />;
}

/**
 * The shared backdrop for persistent app chrome. Floating rows blur the
 * content progressively. Use a page fade only when blur is unavailable.
 */
export function ChromeBackdrop({
  frosted = true,
  scrollbarOcclusion,
  floatingFadeHeight,
  topBlurExtension = IS_IOS ? spacing.lg : spacing.sm,
}: Props) {
  const c = useThemeColors();
  const { width } = useWindowDimensions();
  const railBackground = useRailBackground();
  const blurAvailable = useChromeEdgeBlurAvailable();
  const canBlur = frosted && blurAvailable;
  const edge = scrollbarOcclusion;
  const extension = edge === 'top' && canBlur ? topBlurExtension : 0;
  const fadeHeight = (floatingFadeHeight ?? 0) + extension;

  const reportHeader = useContext(ReportHeaderFade);
  useLayoutEffect(() => {
    if (IS_ELECTRON || edge !== 'top' || floatingFadeHeight === undefined || !reportHeader) return;
    reportHeader(fadeHeight);
    return () => reportHeader(0);
  }, [edge, fadeHeight, floatingFadeHeight, reportHeader]);

  return (
    <View
      style={[StyleSheet.absoluteFill, railBackground, { pointerEvents: 'none' }]}
      {...scrollbarProps(edge)}
    >
      {floatingFadeHeight !== undefined && edge ? (
        <View
          {...scrollbarProps(edge === 'top' ? edge : undefined)}
          style={{ position: 'absolute', left: 0, right: 0, [edge]: 0, height: fadeHeight }}
        >
          {canBlur ? (
            <ChromeEdgeBlur edge={edge} height={fadeHeight} />
          ) : (
            // Redraw the fallback SVG at the new width when switching iPhone displays.
            <EdgeFade
              key={IS_IPHONE ? width : undefined}
              edge={edge}
              color={c.background}
              height={fadeHeight}
              profile={edge === 'top' ? 'headerFallback' : 'footerFallback'}
              strength={edge === 'top' ? 1 : 0.86}
            />
          )}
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

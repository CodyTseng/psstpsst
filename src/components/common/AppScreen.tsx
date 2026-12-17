import { BlurTargetView } from 'expo-blur';
import { createContext, type ReactNode, useContext, useRef, useState } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { PageAppearance } from '@/lib/page-appearance';
import { useEffectiveColorScheme, useThemeColors } from '@/theme';

import { HeaderFadeHeight, ReportHeaderFade } from './scroll-indicator';
import { RailBackgroundProvider } from './RailBackground';
import { ChromeBlurTarget, supportsChromeBlurTarget } from './ChromeBlurTarget';

type Props = {
  children: ReactNode;
  /** Extend decorative layers under the vertical system bar on single-pane screens. */
  extendBackgroundUnderRail?: boolean;
  /** Floating chrome drawn above the screen body, outside its blur target. */
  floatingHeader?: ReactNode;
  floatingFooter?: ReactNode;
  /** Window-edge chrome bypasses horizontal padding while retaining vertical safe areas. */
  windowOverlay?: ReactNode;
  /** Vertical safe-area edges. Horizontal safe areas are always applied so
   * ordinary screens stay clear of landscape notches and rounded corners. */
  edges?: readonly ('top' | 'bottom')[];
  /** Validated embedded-document color for the host-owned safe-area canvas. */
  appearance?: PageAppearance;
  statusBarActive?: boolean;
  statusBarFollowsAppearance?: boolean;
  /** Overlay whose backdrop is already painted by its parent. */
  transparent?: boolean;
};

type HorizontalEdge = 'left' | 'right';

const HorizontalSafeAreaEdgesContext = createContext<readonly HorizontalEdge[]>(['left', 'right']);

export function useAppScreenHorizontalEdges() {
  return useContext(HorizontalSafeAreaEdgesContext);
}

/** Masks physical-window safe areas at pane boundaries: a primary pane owns
 * only the outer start edge, while its detail pane owns the outer end edge. */
export function AppScreenHorizontalSafeArea({
  children,
  edges,
}: {
  children: ReactNode;
  edges: readonly HorizontalEdge[];
}) {
  return (
    <HorizontalSafeAreaEdgesContext.Provider value={edges}>
      {children}
    </HorizontalSafeAreaEdgesContext.Provider>
  );
}

/** Screen-level container that paints the themed background edge-to-edge. */
export function AppScreen({
  children,
  extendBackgroundUnderRail = false,
  floatingHeader,
  floatingFooter,
  windowOverlay,
  edges = ['top', 'bottom'],
  appearance,
  statusBarActive = true,
  statusBarFollowsAppearance = true,
  transparent = false,
}: Props) {
  const c = useThemeColors();
  const scheme = useEffectiveColorScheme();
  const horizontalEdges = useAppScreenHorizontalEdges();
  const [headerFade, setHeaderFade] = useState(0);
  const blurTarget = useRef<View>(null);
  const useBlurTarget = supportsChromeBlurTarget && (!!floatingHeader || !!floatingFooter);
  const dark = statusBarFollowsAppearance && appearance ? appearance.dark : scheme === 'dark';
  const backgroundColor = transparent ? 'transparent' : (appearance?.background ?? c.background);
  const screen = (
    <View style={{ flex: 1, backgroundColor }}>
      {statusBarActive ? <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} /> : null}
      <SafeAreaView style={{ flex: 1 }} edges={[...horizontalEdges, ...edges]}>
        {/* Anchor absolute headers and footers to the usable content box, inside the system rail. */}
        <View style={{ flex: 1 }}>
          <ReportHeaderFade.Provider value={setHeaderFade}>
            <HeaderFadeHeight.Provider value={headerFade}>
              {useBlurTarget ? (
                <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
                  <View style={{ flex: 1, backgroundColor }}>{children}</View>
                </BlurTargetView>
              ) : (
                children
              )}
            </HeaderFadeHeight.Provider>
            <ChromeBlurTarget.Provider value={useBlurTarget ? blurTarget : undefined}>
              {floatingHeader}
              {floatingFooter}
            </ChromeBlurTarget.Provider>
          </ReportHeaderFade.Provider>
        </View>
      </SafeAreaView>
      {windowOverlay ? (
        <SafeAreaView
          edges={edges}
          style={[StyleSheet.absoluteFill, { pointerEvents: 'box-none' }]}
        >
          <View style={{ flex: 1, pointerEvents: 'box-none' }}>{windowOverlay}</View>
        </SafeAreaView>
      ) : null}
    </View>
  );
  // A split scene already ends before the native tab controller.
  return extendBackgroundUnderRail ? (
    <RailBackgroundProvider enabled={horizontalEdges.length === 2}>{screen}</RailBackgroundProvider>
  ) : (
    screen
  );
}

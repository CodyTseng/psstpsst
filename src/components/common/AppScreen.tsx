import { BlurTargetView } from 'expo-blur';
import { createContext, type ReactNode, type RefObject, useContext, useRef } from 'react';
import { StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import type { PageAppearance } from '@/lib/page-appearance';
import { getFloatingTabBarLayout } from '@/lib/layout/bottom-chrome';
import { useEffectiveColorScheme, useThemeColors } from '@/theme';

import { RailBackgroundProvider } from './RailBackground';
import { ChromeBackdrop } from './ChromeBackdrop';
import { ChromeBlurTarget, supportsChromeBlurTarget } from './ChromeBlurTarget';

type Props = {
  children: ReactNode;
  /** Extend decorative layers under the vertical system bar on single-pane screens. */
  extendBackgroundUnderRail?: boolean;
  /** Floating chrome drawn above the screen body, outside its blur target. */
  floatingHeader?: ReactNode;
  floatingFooter?: ReactNode;
  /** Keep Android tab chrome next to the scene it samples. */
  floatingTabBar?: boolean;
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
  floatingTabBar = false,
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
  const blurTarget = useRef<View>(null);
  const blurFloatingTabBar = supportsChromeBlurTarget && floatingTabBar;
  const useBlurTarget =
    supportsChromeBlurTarget && (!!floatingHeader || !!floatingFooter || blurFloatingTabBar);
  const dark = statusBarFollowsAppearance && appearance ? appearance.dark : scheme === 'dark';
  const backgroundColor = transparent ? 'transparent' : (appearance?.background ?? c.background);
  const screen = (
    <View style={{ flex: 1, backgroundColor }}>
      {statusBarActive ? <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} /> : null}
      <SafeAreaView style={{ flex: 1 }} edges={[...horizontalEdges, ...edges]}>
        {/* Anchor absolute headers and footers to the usable content box, inside the system rail. */}
        <View style={{ flex: 1 }}>
          {useBlurTarget ? (
            <BlurTargetView ref={blurTarget} style={{ flex: 1 }}>
              <View style={{ flex: 1, backgroundColor }}>{children}</View>
            </BlurTargetView>
          ) : (
            children
          )}
          <ChromeBlurTarget.Provider value={useBlurTarget ? blurTarget : undefined}>
            {floatingHeader}
            {floatingFooter}
          </ChromeBlurTarget.Provider>
        </View>
      </SafeAreaView>
      {blurFloatingTabBar ? <TabEdgeBlur target={blurTarget} /> : null}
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

function TabEdgeBlur({ target }: { target: RefObject<View | null> }) {
  const { bottom } = useSafeAreaInsets();
  const { height } = getFloatingTabBarLayout(bottom);
  return (
    <ChromeBlurTarget.Provider value={target}>
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height,
          pointerEvents: 'none',
        }}
      >
        <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={height} />
      </View>
    </ChromeBlurTarget.Provider>
  );
}

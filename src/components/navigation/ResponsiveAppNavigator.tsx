import {
  createNativeStackProps,
  createStandardRouterNavigator,
  NativeStackView,
  type NativeStackDescriptorMap,
  type NativeStackNavigationEventMap,
  type NativeStackNavigationOptions,
  type NavigatorContentProps,
} from 'expo-router';
import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { WideRailContext } from '@/hooks/use-composer-bottom-inset';
import { DisplayDivision, type Division } from '@/platform/display-division';
import { PrimaryPane } from './PrimaryPane';
import { IncomingMessageBannerHost } from './incoming-message-banner-host';
import { NATIVE_SWIPE_BACK_SCREEN_OPTIONS } from './native-stack-options';

import { AppScreenHorizontalSafeArea } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { SearchShortcutPaneContext } from '@/components/search/search-shortcut';
import { useIsRTL } from '@/i18n/direction';
import {
  PRIMARY_ROUTE_NAME,
  responsiveStackRouter,
} from '@/components/navigation/responsive-stack-router';
import { getPendingWideTransitionEndRouteKey } from '@/components/navigation/wide-transition';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { setRenderedPrimaryPaneWidth } from '@/stores/pane-layout.store';
import { spacing, useThemeColors } from '@/theme';

type StackEvents = {
  [Event in keyof NativeStackNavigationEventMap]: NativeStackNavigationEventMap[Event] & {
    canPreventDefault: false;
  };
};
type StackContent = NavigatorContentProps<
  NativeStackNavigationOptions,
  StackEvents,
  { width: number; wide: boolean },
  ReturnType<typeof createNativeStackProps>
>;

const ResponsiveStack = createStandardRouterNavigator(
  ResponsiveNavigatorView,
  responsiveStackRouter,
  {
    createProps: createNativeStackProps,
  },
);

type Props = {
  backgroundColor: string;
};

/** Keeps the app's native stack on narrow windows and presents that same route
 * state as a persistent primary pane plus a detail pane on wide windows. */
export function ResponsiveAppNavigator({ backgroundColor }: Props) {
  const reducedMotion = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const wide = isWideLayoutSize(width, height);

  return (
    <ResponsiveStack
      width={width}
      wide={wide}
      screenOptions={({ route }) => {
        const opensScanner =
          route.name === 'wallet-send' &&
          !(route.params && 'input' in route.params && route.params.input);
        return {
          ...NATIVE_SWIPE_BACK_SCREEN_OPTIONS,
          gestureEnabled: !wide && route.name !== 'explore-run' && route.name !== 'napplet-run',
          headerShown: false,
          contentStyle: { backgroundColor },
          animation: wide
            ? 'none'
            : opensScanner
              ? reducedMotion
                ? 'fade'
                : 'slide_from_bottom'
              : 'default',
          animationMatchesGesture: !wide && opensScanner,
        };
      }}
    />
  );
}

function ResponsiveNavigatorView(props: StackContent) {
  const { width, wide, state, descriptors, emitter, isPreloaded, isRemovalPrevented, pop } = props;
  const c = useThemeColors();
  const isRTL = useIsRTL();
  const primaryRoute = wide
    ? state.routes.find((route) => route.name === PRIMARY_ROUTE_NAME)
    : undefined;
  const activeRoute = state.routes[state.index];
  const activeRouteKey = wide && Platform.OS === 'web' ? activeRoute?.key : undefined;
  const lastTransitionEndRouteKey = useRef<string | null>(null);
  const primaryDescriptor = primaryRoute ? descriptors[primaryRoute.key] : undefined;
  // Keep the focused detail in its keyed stack scene across folds. The wide
  // layout owns the tabs separately and only renders the visible detail.
  const stackDescriptors = wide
    ? Object.fromEntries(
        state.routes.map((route) => {
          const descriptor = descriptors[route.key];
          if (route === activeRoute && route !== primaryRoute) return [route.key, descriptor];
          return [
            route.key,
            {
              ...descriptor,
              render: () => (route === primaryRoute ? <WideDetailPrompt /> : null),
            },
          ];
        }),
      )
    : descriptors;
  const detailOwnsSearch =
    wide && (activeRoute?.name === 'open-source' || activeRoute?.name === 'chat-search/[key]');
  const primarySafeEdge = isRTL ? 'right' : 'left';
  const detailSafeEdge = isRTL ? 'left' : 'right';
  const rail = useVerticalBarEdgeIOS() !== null && wide;
  const insets = useSafeAreaInsets();
  // Leave the system rail uncovered for native tab taps. The detail scene is
  // already inset by this margin and must not apply the same safe area again.
  const detailInset = rail ? insets[detailSafeEdge] : 0;
  const [division, setDivision] = useState<Division | null>(null);
  // Rotating removes the native observer. Discard its last reading even if
  // the fold becomes inactive while the observer is offscreen.
  if (!rail && division) setDivision(null);
  const fold = rail ? division : null;
  // The fold belongs to the full window, before subtracting the system rail.
  const fixedWidth = fold ? (isRTL ? width - fold.center : fold.center) : undefined;
  const foldInset = fold ? fold.width / 2 : 0;
  useEffect(() => {
    if (fixedWidth !== undefined) setRenderedPrimaryPaneWidth(fixedWidth - foldInset);
  }, [fixedWidth, foldInset]);

  useEffect(() => {
    if (wide) return () => setRenderedPrimaryPaneWidth(null);
  }, [wide]);

  // The web stack has no native transition events. Publish an entering
  // transition completion on the next task so screens can reuse the app-wide
  // post-transition focus and deferred-render hooks. The navigation context can
  // be recreated by event listeners, so a route instance must publish this
  // completion at most once.
  useEffect(() => {
    const routeKey = getPendingWideTransitionEndRouteKey(
      lastTransitionEndRouteKey.current,
      activeRouteKey,
    );
    if (!routeKey) return;

    const timer = setTimeout(() => {
      const routeKeyToEmit = getPendingWideTransitionEndRouteKey(
        lastTransitionEndRouteKey.current,
        activeRouteKey,
      );
      if (!routeKeyToEmit) return;

      // Set the guard before emitting because listeners can synchronously
      // recreate the navigation context.
      lastTransitionEndRouteKey.current = routeKeyToEmit;
      emitter.emit({
        type: 'transitionEnd',
        target: routeKeyToEmit,
        data: { closing: false },
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [activeRouteKey, emitter]);

  return (
    <>
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.background }}>
        {wide ? (
          <AppScreenHorizontalSafeArea edges={[primarySafeEdge]}>
            <PrimaryPane
              windowWidth={width - detailInset}
              tabHostWidth={rail ? width : undefined}
              fixedWidth={fixedWidth}
              onWidthChange={fixedWidth === undefined ? setRenderedPrimaryPaneWidth : undefined}
            >
              <SearchShortcutPaneContext.Provider value={detailOwnsSearch ? 'primary' : 'single'}>
                {primaryDescriptor?.render()}
              </SearchShortcutPaneContext.Provider>
            </PrimaryPane>
          </AppScreenHorizontalSafeArea>
        ) : null}
        <AppScreenHorizontalSafeArea
          edges={!wide ? ['left', 'right'] : rail ? [] : [detailSafeEdge]}
        >
          <View
            style={{
              flex: 1,
              marginEnd: detailInset,
              marginStart: foldInset,
              backgroundColor: c.background,
            }}
          >
            <SearchShortcutPaneContext.Provider value={detailOwnsSearch ? 'detail' : 'single'}>
              <WideRailContext.Provider value={rail}>
                <NativeStackView
                  state={state}
                  descriptors={stackDescriptors as NativeStackDescriptorMap}
                  emit={emitter.emit}
                  isPreloaded={isPreloaded}
                  isRemovalPrevented={isRemovalPrevented}
                  pop={pop}
                />
              </WideRailContext.Provider>
            </SearchShortcutPaneContext.Provider>
          </View>
        </AppScreenHorizontalSafeArea>
        {rail && DisplayDivision ? (
          <DisplayDivision
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            onDivisionChange={({ nativeEvent: { center, width } }) =>
              setDivision(center ? { center, width } : null)
            }
          />
        ) : null}
      </View>
      <IncomingMessageBannerHost wide={wide} state={state} />
    </>
  );
}

function WideDetailPrompt() {
  const { t } = useTranslation();

  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.lg,
      }}
    >
      <AppText variant="body" tone="muted" align="center">
        {t('conversations.select_chat_prompt')}
      </AppText>
    </View>
  );
}

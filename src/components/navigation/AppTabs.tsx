import { Compass as CompassBold } from '@solar-icons/react-native/category/map/Bold/Compass';
import { Compass as CompassLinear } from '@solar-icons/react-native/category/map/Linear/Compass';
import { router, Tabs } from 'expo-router';
import {
  BottomTabBar,
  type BottomTabBarProps,
} from 'expo-router/build/react-navigation/bottom-tabs';
import { PlatformPressable } from 'expo-router/build/react-navigation/elements';
import { ChatRound as ChatRoundBold } from '@solar-icons/react-native/category/messages/Bold/ChatRound';
import { ChatRound as ChatRoundLinear } from '@solar-icons/react-native/category/messages/Linear/ChatRound';
import { UserCircle as UserCircleBold } from '@solar-icons/react-native/category/users/Bold/UserCircle';
import { UserCircle as UserCircleLinear } from '@solar-icons/react-native/category/users/Linear/UserCircle';
import {
  createContext,
  type ComponentProps,
  type ComponentType,
  useContext,
  useLayoutEffect,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AccountSwitcherSheet } from '@/components/account/AccountSwitcherSheet';
import { AccountTabIcon } from '@/components/account/AccountTabIcon';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { supportsChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { TabIconWithBadge } from '@/components/navigation/tab-icon-with-badge';
import { PrimaryPaneNavigationProvider } from '@/components/navigation/primary-pane-navigation';
import { TabSearchChrome } from '@/components/search/tab-search-chrome';
import {
  getFloatingTabBarHorizontalInsets,
  getFloatingTabBarLayout,
  getTabHighlightLayout,
  tabSlotInset,
} from '@/lib/layout/bottom-chrome';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { useIsRTL } from '@/i18n/direction';
import { type DesktopContextMenuEvent, IS_ANDROID, IS_ELECTRON } from '@/lib/platform';
import {
  fontWeight,
  radius,
  spacing,
  typography,
  uiDensity,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';
import { floatingTabBar } from '@/theme/layout';
import { manipulationTiming } from '@/theme/motion';
import { tabSelectionTiming } from '@/theme/tab-selection-motion';
import { useTabBadges } from './use-tab-badges';

const TAB_SELECTION_TIMING = IS_ANDROID || IS_ELECTRON ? tabSelectionTiming : manipulationTiming;

export function AppTabs() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const surfaceShadow = useSurfaceShadow();
  const isRTL = useIsRTL();
  const insets = useSafeAreaInsets();
  const { height: barHeight, surfaceHeight, top, bottom } = getFloatingTabBarLayout(insets.bottom);
  const { width, height } = useWindowDimensions();
  const wide = isWideLayoutSize(width, height);
  const [barWidth, setBarWidth] = useState(0);
  const { left: leftInset, right: rightInset } = getFloatingTabBarHorizontalInsets(
    barWidth,
    insets,
    wide,
    isRTL,
  );
  const { displayedTotalUnread, quietRequests, unreadRequests } = useTabBadges();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [searchOwner, setSearchOwner] = useState<symbol | null>(null);

  return (
    <PrimaryPaneNavigationProvider>
      <TabSearchChrome.Provider value={{ setOwner: setSearchOwner, bottomInset: insets.bottom }}>
        <Tabs
          tabBar={renderFloatingTabBar}
          screenOptions={{
            headerShown: false,
            tabBarActiveTintColor: c.accent,
            tabBarInactiveTintColor: c.textMuted,
            tabBarLabelPosition: 'below-icon',
            tabBarIconStyle: styles.iconSlot,
            tabBarButton: FloatingTabButton,
            tabBarStyle: [
              styles.tabBar,
              {
                backgroundColor: 'transparent',
                borderTopWidth: 0,
                elevation: 0,
                boxShadow: 'none',
                position: 'absolute',
                height: barHeight,
                paddingTop: top,
                paddingBottom: bottom,
                paddingLeft: leftInset + tabSlotInset,
                paddingRight: rightInset + tabSlotInset,
                display: searchOwner ? 'none' : undefined,
              },
            ],
            tabBarBackground: () => (
              <View
                style={StyleSheet.absoluteFill}
                onLayout={({ nativeEvent }) => setBarWidth(nativeEvent.layout.width)}
              >
                {supportsChromeBlurTarget ? null : (
                  <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={barHeight} />
                )}
                <View
                  style={[
                    styles.barSurface,
                    {
                      boxShadow: surfaceShadow.boxShadow,
                      height: surfaceHeight,
                      bottom,
                      left: leftInset,
                      right: rightInset,
                    },
                  ]}
                >
                  <FloatingMaterial />
                  <TabSelectionIndicator surfaceHeight={surfaceHeight} />
                </View>
              </View>
            ),
            tabBarLabelStyle: {
              fontSize: typography.micro.fontSize,
              lineHeight: typography.micro.lineHeight,
              fontWeight: fontWeight.medium,
              fontFamily: typography.micro.fontFamily,
            },
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: t('tabs.conversations'),
              tabBarIcon: ({ color, focused }) => {
                const Icon = focused ? ChatRoundBold : ChatRoundLinear;
                return (
                  <TabIconWithBadge count={displayedTotalUnread}>
                    <Icon color={color as string} size={uiDensity.tabIconSize} />
                  </TabIconWithBadge>
                );
              },
            }}
          />
          <Tabs.Screen
            name="contacts"
            options={{
              title: t('tabs.contacts'),
              tabBarIcon: ({ color, focused }) => {
                const Icon = focused ? UserCircleBold : UserCircleLinear;
                return (
                  <TabIconWithBadge
                    {...(quietRequests ? { dot: unreadRequests > 0 } : { count: unreadRequests })}
                  >
                    <Icon color={color as string} size={uiDensity.tabIconSize} />
                  </TabIconWithBadge>
                );
              },
            }}
          />
          <Tabs.Screen
            name="explore"
            options={{
              title: t('applications.title'),
              tabBarIcon: ({ color, focused }) => {
                const Icon = focused ? CompassBold : CompassLinear;
                return <Icon color={color as string} size={uiDensity.tabIconSize} />;
              },
            }}
          />
          <Tabs.Screen
            name="me"
            listeners={{
              tabLongPress: () => setSwitcherOpen(true),
            }}
            options={{
              title: t('tabs.me'),
              // Electron adds a right-click entry to the account switcher,
              // mirroring the long-press entry; the button is otherwise the
              // default PlatformPressable.
              tabBarButton: IS_ELECTRON
                ? (props) => (
                    <MeTabBarButton {...props} onOpenSwitcher={() => setSwitcherOpen(true)} />
                  )
                : FloatingTabButton,
              tabBarIcon: () => <AccountTabIcon size={uiDensity.tabIconSize} />,
            }}
          />
        </Tabs>
      </TabSearchChrome.Provider>

      <AccountSwitcherSheet
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onAddAccount={() => router.push('/welcome')}
      />
    </PrimaryPaneNavigationProvider>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    pointerEvents: 'box-none',
  },
  barSurface: {
    position: 'absolute',
    pointerEvents: 'none',
    borderRadius: radius.full,
  },
  iconSlot: {
    height: uiDensity.tabIconSize,
  },
  tabButton: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
    paddingVertical: 0,
    rowGap: floatingTabBar.iconLabelGap,
    borderRadius: radius.full,
  },
  tabHighlight: {
    position: 'absolute',
    top: spacing.xs,
    borderRadius: radius.full,
    pointerEvents: 'none',
  },
  tabHover: {
    left: tabSlotInset,
    right: tabSlotInset,
    alignSelf: 'stretch',
    opacity: 0,
  },
});

const FloatingTabState = createContext<BottomTabBarProps['state'] | null>(null);

function renderFloatingTabBar(props: BottomTabBarProps) {
  return (
    <FloatingTabState.Provider value={props.state}>
      <BottomTabBar {...props} />
    </FloatingTabState.Provider>
  );
}

function TabSelectionIndicator({ surfaceHeight }: { surfaceHeight: number }) {
  const state = useContext(FloatingTabState);
  const c = useThemeColors();
  const isRTL = useIsRTL();
  const [width, setWidth] = useState(0);
  const activeIndex = state?.index ?? 0;
  const tabCount = state?.routes.length ?? 1;
  const { slotWidth, highlightWidth } = getTabHighlightLayout(width, tabCount);
  const position = useSharedValue(activeIndex);

  useLayoutEffect(() => {
    position.set(withTiming(activeIndex, TAB_SELECTION_TIMING));
  }, [activeIndex, position]);

  const positionStyle = useAnimatedStyle(
    () => ({
      // Measure from the centre so native RTL left/right swapping cannot
      // change the anchor. Only the translation mirrors with the tab order.
      transform: [
        { translateX: (position.get() - (tabCount - 1) / 2) * slotWidth * (isRTL ? -1 : 1) },
      ],
    }),
    [isRTL, position, slotWidth, tabCount],
  );

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      <Animated.View
        style={[
          styles.tabHighlight,
          {
            alignSelf: 'center',
            width: highlightWidth,
            // Web can collapse an absolutely positioned, center-aligned empty view.
            height: surfaceHeight - spacing.xs * 2,
            backgroundColor: c.insetFill,
          },
          positionStyle,
        ]}
      />
    </View>
  );
}

type DesktopTabBarPressableProps = ComponentProps<typeof PlatformPressable> & {
  /** React Native Web forwards this browser event, but the shared prop types
   * don't expose it (same cast as `DesktopPressable` in ConversationListItem). */
  onContextMenu?: (event: DesktopContextMenuEvent) => void;
};

const DesktopTabBarPressable = PlatformPressable as ComponentType<DesktopTabBarPressableProps>;

function FloatingTabButton({ style, children, ...props }: DesktopTabBarPressableProps) {
  const c = useThemeColors();
  return (
    <DesktopTabBarPressable
      {...props}
      // The selected pill supplies the touch feedback. Suppress Android's
      // native ripple, whose drawable can cover the rectangular item bounds.
      android_ripple={{ color: 'transparent', borderless: false }}
      hoverEffect={
        IS_ELECTRON ? undefined : { color: c.interactionOverlay, hoverOpacity: 1, activeOpacity: 1 }
      }
      style={[style, styles.tabButton]}
    >
      {IS_ELECTRON && !props.disabled ? (
        <View
          {...{ dataSet: { psstpsstTabHover: '' } }}
          style={[
            styles.tabHighlight,
            styles.tabHover,
            {
              height: floatingTabBar.desktopSurfaceHeight - spacing.xs * 2,
              backgroundColor: c.interactionOverlay,
            },
          ]}
        />
      ) : null}
      {children}
    </DesktopTabBarPressable>
  );
}

/** The Electron Me tab button: the default tab button plus a right-click entry
 * to the account switcher, mirroring the touch long-press. */
function MeTabBarButton({
  onOpenSwitcher,
  ...props
}: DesktopTabBarPressableProps & { onOpenSwitcher: () => void }) {
  return (
    <FloatingTabButton
      {...props}
      onContextMenu={(event: DesktopContextMenuEvent) => {
        event.preventDefault?.();
        event.stopPropagation?.();
        onOpenSwitcher();
      }}
    />
  );
}

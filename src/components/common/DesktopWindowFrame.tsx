import { useIsFocused } from 'expo-router';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { CenteredHeaderTitle } from './CenteredHeaderTitle';
import { DESKTOP_OS, IS_ELECTRON } from '@/lib/platform';
import { platform } from '@/platform';
import { useThemeStore } from '@/stores/theme.store';
import { serializeAccent } from '@/theme/accents';
import {
  desktopChrome,
  spacing,
  useThemeColors,
  ThemeColorsContext,
  type ThemeColors,
} from '@/theme';

type WindowTitlebar = {
  title?: string;
  actions?: ReactNode;
  navigation?: ReactNode;
  navigationWidth?: number;
  colors?: ThemeColors;
};
const WindowTitlebarContext = createContext<(value: WindowTitlebar | null) => void>(() => {});

/** Application hosts place their existing actions in the window's single title bar. */
export function useDesktopWindowTitlebar(value: WindowTitlebar | null) {
  const setTitlebar = useContext(WindowTitlebarContext);
  const title = value?.title,
    actions = value?.actions,
    navigation = value?.navigation,
    navigationWidth = value?.navigationWidth,
    colors = value?.colors,
    enabled = value !== null;
  useLayoutEffect(() => {
    if (IS_ELECTRON && enabled)
      setTitlebar({ title, actions, navigation, navigationWidth, colors });
  }, [setTitlebar, title, actions, navigation, navigationWidth, colors, enabled]);
  useLayoutEffect(
    () => () => {
      if (IS_ELECTRON && enabled) setTitlebar(null);
    },
    [setTitlebar, enabled],
  );
}

const ImmersiveTitlebarContext = createContext<Dispatch<SetStateAction<number>>>(() => {});
const VisibleTitlebarContext = createContext<Dispatch<SetStateAction<number>>>(() => {});

/** Shows the existing title bar while an overlay reserves room for it. */
export function useVisibleDesktopTitlebarWhileMounted() {
  const setRequests = useContext(VisibleTitlebarContext);
  useLayoutEffect(() => {
    if (!IS_ELECTRON) return;
    setRequests((count) => count + 1);
    return () => {
      setRequests((count) => count - 1);
    };
  }, [setRequests]);
}

/** Marks a non-interactive Electron surface as a native window drag region. */
export function useDesktopWindowDragRegion(draggable = true) {
  const dragRef = useRef<View>(null);

  useEffect(() => {
    if (!IS_ELECTRON) return;

    // `-webkit-app-region: drag` has no React Native style equivalent; apply it
    // to the host node directly.
    const node = dragRef.current as unknown as HTMLElement | null;
    node?.style.setProperty('-webkit-app-region', draggable ? 'drag' : 'no-drag');
    return () => {
      node?.style.removeProperty('-webkit-app-region');
    };
  }, [draggable]);

  return dragRef;
}

/** Lets a focused Electron route extend its content behind the native title bar. */
export function useImmersiveDesktopTitlebar(enabled: boolean) {
  const focused = useIsFocused();
  useImmersiveDesktopTitlebarWhileMounted(enabled && focused);
}

/**
 * Same effect as {@link useImmersiveDesktopTitlebar}, but for surfaces rendered
 * outside the navigator (the boot screen), where `useFocusEffect` has no
 * navigation context: immersive for as long as the surface stays mounted.
 */
export function useImmersiveDesktopTitlebarWhileMounted(enabled: boolean) {
  const setRequests = useContext(ImmersiveTitlebarContext);
  useLayoutEffect(() => {
    if (!IS_ELECTRON || !enabled) return;
    setRequests((count) => count + 1);
    return () => {
      setRequests((count) => count - 1);
    };
  }, [enabled, setRequests]);
}

/**
 * The desktop window's draggable title bar. Normally it is a muted strip with
 * the centred product name. An immersive route turns it into a transparent
 * overlay so artwork continues beneath the OS caption buttons.
 */
function DesktopTitlebar({
  immersive,
  keepVisible,
  application,
  defaultTitle = 'PsstPsst',
}: {
  immersive: boolean;
  keepVisible: boolean;
  application: WindowTitlebar | null;
  defaultTitle?: string;
}) {
  const hostColors = useThemeColors();
  const c = application?.colors ?? hostColors;
  const preference = useThemeStore((state) => state.preference);
  const accent = useThemeStore((state) => serializeAccent(state.accent));
  const appearanceLoaded = useThemeStore((state) => state.loaded);
  const dragRef = useDesktopWindowDragRegion();
  const actionRef = useDesktopWindowDragRegion(false);
  const navigationRef = useDesktopWindowDragRegion(false);
  const navigationWidth = application?.navigationWidth ?? 0;
  const titleSideInset = application
    ? Math.max(
        (DESKTOP_OS === 'darwin' ? desktopChrome.nativeControlsWidth : 0) + navigationWidth,
        (DESKTOP_OS === 'darwin' ? 0 : desktopChrome.nativeControlsWidth) +
          (application.actions ? desktopChrome.titlebarButtonSize : 0),
      ) +
      spacing.sm +
      spacing.lg
    : desktopChrome.nativeControlsWidth;
  const height = desktopChrome.titlebarHeight;
  const title = application?.title ?? defaultTitle;
  const transparent = immersive && !keepVisible;
  useLayoutEffect(() => {
    if (DESKTOP_OS === 'darwin') return;
    const node = actionRef.current as unknown as HTMLElement | null;
    // Electron exposes the usable title-bar rectangle in CSS pixels, including zoom.
    node?.style.setProperty(
      'right',
      `calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - ${desktopChrome.nativeControlsWidth}px)) + ${spacing.sm}px)`,
    );
  }, [actionRef]);
  useEffect(() => {
    void platform.windowChrome.setTitle(title).catch(() => {});
  }, [title]);

  // Match the OS-painted frame parts to the active title-bar palette without
  // changing the host's persisted appearance preference.
  useEffect(() => {
    void platform.windowChrome.setTheme({
      ...(appearanceLoaded ? { appearance: { preference, accent } } : {}),
      backgroundColor: c.background,
      titlebarColor: c.surfaceMuted,
      symbolColor: c.text,
      transparentTitlebar: transparent,
      titlebarHeight: height,
    });
  }, [
    c.background,
    c.surfaceMuted,
    c.text,
    transparent,
    height,
    appearanceLoaded,
    preference,
    accent,
  ]);

  return (
    <ThemeColorsContext.Provider value={c}>
      <View
        ref={dragRef}
        testID="desktop-window-titlebar"
        style={{
          height,
          backgroundColor: transparent ? undefined : c.surfaceMuted,
          alignItems: 'center',
          justifyContent: 'center',
          ...(immersive
            ? {
                position: 'absolute',
                top: 0,
                start: 0,
                end: 0,
                zIndex: 2,
              }
            : undefined),
        }}
      >
        {transparent ? null : (
          <CenteredHeaderTitle sideInset={titleSideInset}>
            <AppText
              variant="caption"
              numberOfLines={1}
              ellipsizeMode="tail"
              align="center"
              style={{ userSelect: 'none', maxWidth: '100%' }}
            >
              {title}
            </AppText>
          </CenteredHeaderTitle>
        )}
        <View
          ref={navigationRef}
          testID="desktop-window-navigation"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            // Navigation follows the physical system caption controls on macOS.
            left:
              DESKTOP_OS === 'darwin' ? desktopChrome.nativeControlsWidth + spacing.sm : spacing.sm,
            justifyContent: 'center',
          }}
        >
          {application?.navigation}
        </View>
        <View
          ref={actionRef}
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            // Native caption controls retain their physical OS position in RTL layouts.
            right: DESKTOP_OS === 'darwin' ? spacing.sm : desktopChrome.nativeControlsWidth,
            justifyContent: 'center',
          }}
        >
          {application?.actions}
        </View>
      </View>
    </ThemeColorsContext.Provider>
  );
}

/**
 * Root frame for the Electron window: mounts normal title-bar chrome above the
 * app, or overlays it for a focused immersive route. Other runtimes render
 * children untouched.
 */
export function DesktopWindowFrame({ children, title }: { children: ReactNode; title?: string }) {
  const c = useThemeColors();
  const [immersiveTitlebarRequests, setImmersiveTitlebarRequests] = useState(0);
  const [visibleTitlebarRequests, setVisibleTitlebarRequests] = useState(0);
  const [titlebar, setTitlebar] = useState<WindowTitlebar | null>(null);
  if (!IS_ELECTRON) return <>{children}</>;
  return (
    <ImmersiveTitlebarContext.Provider value={setImmersiveTitlebarRequests}>
      <VisibleTitlebarContext.Provider value={setVisibleTitlebarRequests}>
        <WindowTitlebarContext.Provider value={setTitlebar}>
          <View style={{ flex: 1, backgroundColor: c.background }}>
            <DesktopTitlebar
              immersive={immersiveTitlebarRequests > 0}
              keepVisible={visibleTitlebarRequests > 0}
              application={titlebar}
              defaultTitle={title}
            />
            <View style={{ flex: 1 }}>{children}</View>
          </View>
        </WindowTitlebarContext.Provider>
      </VisibleTitlebarContext.Provider>
    </ImmersiveTitlebarContext.Provider>
  );
}

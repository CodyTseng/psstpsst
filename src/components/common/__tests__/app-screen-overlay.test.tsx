import { BlurTargetView } from 'expo-blur';
import { useContext } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { HeaderCorner } from '@/hooks/use-header-top-inset';
import { AppScreen, AppScreenHorizontalSafeArea } from '../AppScreen';
import { ChromeBackdrop } from '../ChromeBackdrop';
import { useRailBackground } from '../RailBackground';
import { ChromeBlurTarget } from '../ChromeBlurTarget';

jest.mock('@/theme', () => ({
  useThemeColors: () => ({ background: 'background' }),
  useEffectiveColorScheme: () => 'light',
}));
jest.mock('expo-blur', () => ({
  BlurTargetView: ({ children }: { children: React.ReactNode }) => children,
}));
let mockRTL = false;
jest.mock('@/i18n/direction', () => ({ useIsRTL: () => mockRTL }));
let mockEdge: 'leading' | 'trailing' | null = null;
let mockInsets = { left: 0, right: 0, bottom: 24 };
jest.mock('expo-status-bar', () => ({ useVerticalBarEdgeIOS: () => mockEdge }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => mockInsets,
}));
jest.mock('../ChromeBlurTarget', () => ({
  ...jest.requireActual('../ChromeBlurTarget'),
  supportsChromeBlurTarget: true,
}));
jest.mock('../ChromeBackdrop', () => ({ ChromeBackdrop: jest.fn(() => null) }));

it.each([['left', 'right'], ['right']] as const)(
  'keeps window chrome outside horizontal content insets: %s',
  (...horizontalEdges) => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <AppScreenHorizontalSafeArea edges={horizontalEdges}>
          <AppScreen edges={['top', 'bottom']} windowOverlay={<View testID="drawer" />}>
            <View testID="document" />
          </AppScreen>
        </AppScreenHorizontalSafeArea>,
      );
    });
    const [content, overlay] = renderer.root.findAllByType(SafeAreaView);
    expect(content.props.edges).toEqual([...horizontalEdges, 'top', 'bottom']);
    expect(content.findAllByProps({ testID: 'drawer' })).toHaveLength(0);
    expect(overlay.props.edges).toEqual(['top', 'bottom']);
    expect(StyleSheet.flatten(overlay.props.style)).toMatchObject({
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
      pointerEvents: 'box-none',
    });
    expect(overlay.findAllByProps({ testID: 'document' })).toHaveLength(0);
    expect(overlay.findByProps({ testID: 'drawer' })).toBeTruthy();
    act(() => renderer.unmount());
  },
);

it('uses one Android scene capture for both edges but draws the chrome outside it', () => {
  const targets: unknown[] = [];
  jest.mocked(ChromeBackdrop).mockImplementation(function BackdropProbe() {
    const target = useContext(ChromeBlurTarget);
    targets.push(target);
    return <View />;
  });
  let renderer!: ReactTestRenderer;
  try {
    act(() => {
      renderer = create(
        <AppScreen
          edges={[]}
          floatingTabBar
          floatingHeader={<ChromeBackdrop scrollbarOcclusion="top" />}
        >
          <View testID="content" />
        </AppScreen>,
      );
    });
    const capture = renderer.root.findByType(BlurTargetView);
    expect(capture.findByProps({ testID: 'content' })).toBeTruthy();
    expect(capture.findAllByType(ChromeBackdrop)).toHaveLength(0);
    expect(
      renderer.root.findAllByType(ChromeBackdrop).map((chrome) => chrome.props.scrollbarOcclusion),
    ).toEqual(['top', 'bottom']);
    expect(targets[0]).toBeDefined();
    expect(targets[1]).toBe(targets[0]);
  } finally {
    act(() => renderer?.unmount());
    jest.mocked(ChromeBackdrop).mockReset();
  }
});

it('extends only full-width artwork under the active rail and preserves the foreground on fold', () => {
  let renderer!: ReactTestRenderer;
  function Artwork() {
    return <View testID="artwork" style={useRailBackground()} />;
  }
  function screen(edges: readonly ('left' | 'right')[] = ['left', 'right']) {
    return (
      <AppScreenHorizontalSafeArea edges={edges}>
        <AppScreen edges={[]} extendBackgroundUnderRail>
          <Artwork />
          <View testID="composer" />
        </AppScreen>
      </AppScreenHorizontalSafeArea>
    );
  }
  const artwork = () => renderer.root.findByProps({ testID: 'artwork' }).props.style;
  try {
    mockInsets = { left: 0, right: 84, bottom: 24 };
    mockEdge = 'trailing';
    act(() => {
      renderer = create(screen());
    });
    const foreground = renderer.root.findByProps({ testID: 'composer' });
    expect(renderer.root.findByType(SafeAreaView).props.edges).toEqual(['left', 'right']);
    expect(artwork()).toMatchObject({ marginEnd: -84 });
    expect(foreground.props.style).toBeUndefined();

    act(() => renderer.update(screen([])));
    expect(artwork()).toBeUndefined();
    expect(renderer.root.findByProps({ testID: 'composer' })).toBe(foreground);

    mockEdge = 'leading';
    mockInsets = { left: 76, right: 0, bottom: 24 };
    act(() => renderer.update(screen()));
    expect(artwork()).toMatchObject({ marginStart: -76 });
    mockRTL = true;
    act(() => renderer.update(screen()));
    expect(artwork()).toMatchObject({ marginEnd: -76 });
    mockEdge = null;
    act(() => renderer.update(screen()));
    expect(artwork()).toBeUndefined();
  } finally {
    mockRTL = false;
    mockEdge = null;
    mockInsets = { left: 0, right: 0, bottom: 24 };
    act(() => renderer?.unmount());
  }
});

it('keeps portrait artwork and list backgrounds edge to edge', () => {
  let renderer!: ReactTestRenderer;
  function Wallpaper() {
    return <View testID="wallpaper" style={useRailBackground()} />;
  }
  function page(edges: readonly ('left' | 'right')[]) {
    return (
      <HeaderCorner.Provider value={{ start: 0, end: 144, height: 82 }}>
        <AppScreenHorizontalSafeArea edges={edges}>
          <AppScreen extendBackgroundUnderRail>
            <Wallpaper />
          </AppScreen>
        </AppScreenHorizontalSafeArea>
      </HeaderCorner.Provider>
    );
  }
  const padding = () =>
    StyleSheet.flatten(renderer.root.findByType(SafeAreaView).props.style).paddingHorizontal;
  const artwork = () => renderer.root.findByProps({ testID: 'wallpaper' }).props.style;
  act(() => {
    renderer = create(page(['left', 'right']));
  });
  expect(padding() ?? 0).toBe(0);
  expect(artwork()).toBeUndefined();
  act(() => renderer.update(page(['right'])));
  expect(padding() ?? 0).toBe(0);
  expect(artwork()).toBeUndefined();
  act(() => renderer.unmount());
});

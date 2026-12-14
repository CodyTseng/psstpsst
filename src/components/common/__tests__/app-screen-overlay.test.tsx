import { BlurTargetView } from 'expo-blur';
import { useContext } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppScreen, AppScreenHorizontalSafeArea } from '../AppScreen';
import { ChromeBackdrop } from '../ChromeBackdrop';
import { ChromeBlurTarget } from '../ChromeBlurTarget';

jest.mock('@/theme', () => ({
  useThemeColors: () => ({ background: 'background' }),
  useEffectiveColorScheme: () => 'light',
}));
jest.mock('expo-blur', () => ({
  BlurTargetView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  useSafeAreaInsets: () => ({ bottom: 24 }),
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

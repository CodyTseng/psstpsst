import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import { ChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { EmojiPickerSheet } from '../EmojiPickerSheet';
import * as platformFlags from '@/lib/platform';
import { overlayPresentation } from '@/services/presentation/overlays';

const mockPush = jest.fn();
const mockTrackBlurTarget = jest.fn();

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('react-native-keyboard-controller', () => ({
  useReanimatedKeyboardAnimation: () => ({
    height: { value: 0 },
    progress: { value: 0 },
  }),
}));

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react') as typeof import('react');
  const { FlatList, View } = jest.requireActual('react-native') as typeof import('react-native');
  const timing = (
    value: number,
    _config?: unknown,
    completion?: (finished: boolean) => void,
  ) => {
    if (value === 0) completion?.(true);
    else if (completion) setTimeout(() => completion(true), 16);
    return value;
  };
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: () => FlatList,
    },
    Easing: {
      cubic: jest.fn(),
      in: () => jest.fn(),
      out: () => jest.fn(),
    },
    FadeIn: { duration: () => undefined },
    runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
    useAnimatedScrollHandler: () => jest.fn(),
    useAnimatedStyle: (factory: () => unknown) => factory(),
    useSharedValue: (value: number) => useRef({ value }).current,
    withSpring: timing,
    withTiming: timing,
  };
});

jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native') as typeof import('react-native');
  const gesture = {
    activeOffsetY: () => gesture,
    onEnd: () => gesture,
    onUpdate: () => gesture,
    simultaneousWithExternalGesture: () => gesture,
  };
  return {
    Gesture: {
      Native: () => gesture,
      Pan: () => gesture,
      Simultaneous: () => gesture,
    },
    GestureDetector: View,
    GestureHandlerRootView: View,
  };
});

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('@/hooks/use-add-custom-emoji', () => ({
  useAddCustomEmoji: () => jest.fn(),
}));

jest.mock('@/i18n/direction', () => ({
  useLanguageDirection: () => 'ltr',
}));

jest.mock('@/theme', () => ({
  pointerActionMenuRadius: 20,
  sheetCornerRadius: 28,
  contentWidth: { sheet: 600 },
  emojiPickerLayout: { horizontalGutter: 16 },
  emojiSize: { desktopGrid: {}, grid: {} },
  radius: { lg: 12, md: 8, '2xl': 24 },
  useSurfaceShadow: () => ({}),
  spacing: { sm: 8, md: 12, xl: 20 },
  uiDensity: { segmentedControlHeight: 44 },
  useThemeColors: () => ({
    accent: '#000',
    accentSoft: '#000',
    background: '#fff',
    border: '#000',
    overlay: '#000',
    surfaceElevated: '#fff',
    surfaceMuted: '#fff',
    text: '#000',
    textMuted: '#000',
  }),
}));

jest.mock('@/components/common/SegmentedControl', () => {
  const { useContext } = jest.requireActual<typeof import('react')>('react');
  const { ChromeBlurTarget } = jest.requireActual<typeof import('@/components/common/ChromeBlurTarget')>(
    '@/components/common/ChromeBlurTarget',
  );
  return {
    SegmentedControl: () => {
      mockTrackBlurTarget(useContext(ChromeBlurTarget));
      return null;
    },
  };
});

jest.mock('../EmojiPickerPanel', () => {
  const React = jest.requireActual('react') as typeof import('react');
  const { Pressable } = jest.requireActual('react-native') as typeof import('react-native');
  return {
    EmojiPickerPanel: ({ onOpenEmojiPacks }: { onOpenEmojiPacks: () => void }) =>
      React.createElement(Pressable, {
        accessibilityLabel: 'emoji.my_packs',
        onPress: onOpenEmojiPacks,
      }),
  };
});

jest.mock('../emoji-picker-tabs', () => ({
  EmojiPickerTabs: () => null,
}));

jest.mock('../emoji-picker-search-field', () => ({
  EmojiPickerSearchField: () => null,
}));

describe('EmojiPickerSheet close navigation', () => {
  let renderer: ReactTestRenderer | null = null;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
    mockPush.mockClear();
    mockTrackBlurTarget.mockClear();
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([
    { electron: false, anchored: false, corners: { borderTopLeftRadius: 28, borderTopRightRadius: 28 } },
    { electron: true, anchored: true, corners: { borderRadius: 20 } },
    { electron: true, anchored: false, corners: { borderTopLeftRadius: 28, borderTopRightRadius: 28 } },
  ])('uses the presentation corner radius (Electron: $electron, anchored: $anchored)', ({ electron, anchored, corners }) => {
    jest.useFakeTimers();
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', electron);
    act(() => {
      renderer = create(<EmojiPickerSheet
        visible
        initialMode="custom"
        popoverAnchor={anchored ? { x: 24, y: 48, width: 32, height: 32 } : undefined}
        onClose={() => {}}
        onSelect={() => {}}
      />);
    });

    const cardStyles = renderer!.root.findAllByType(View).map(view => StyleSheet.flatten(view.props.style));
    expect(cardStyles).toContainEqual(expect.objectContaining(corners));
  });

  it('keeps the picker mounted until the packs action runs after close', () => {
    jest.useFakeTimers();

    function Owner() {
      const React = jest.requireActual('react') as typeof import('react');
      const [mounted, setMounted] = React.useState(true);
      const [visible, setVisible] = React.useState(true);

      return mounted ? (
        <EmojiPickerSheet
          visible={visible}
          initialMode="custom"
          onClose={() => setVisible(false)}
          onClosed={() => setMounted(false)}
          onSelect={() => {}}
        />
      ) : null;
    }

    act(() => {
      renderer = create(
        <ChromeBlurTarget.Provider value={{ current: null }}>
          <Owner />
        </ChromeBlurTarget.Provider>,
      );
    });
    act(() => {
      jest.runOnlyPendingTimers();
    });

    expect(renderer!.root.findByType(SegmentedControl).props).toMatchObject({ compact: true, overContent: true });
    expect(mockTrackBlurTarget).toHaveBeenLastCalledWith(undefined);
    expect(overlayPresentation.getSnapshot()).toBe(true);
    const packsTab = renderer!.root.findByProps({ accessibilityLabel: 'emoji.my_packs' });
    act(() => {
      packsTab.props.onPress();
    });
    expect(mockPush).not.toHaveBeenCalled();
    expect(overlayPresentation.getSnapshot()).toBe(true);
    act(() => {
      jest.runAllTimers();
    });

    expect(mockPush).toHaveBeenCalledWith('/emoji-packs');
    expect(renderer!.toJSON()).toBeNull();
    expect(overlayPresentation.getSnapshot()).toBe(false);
  });
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Modal,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { BottomSheet } from '@/components/common/BottomSheet';
import { ChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { EmojiPickerSheet } from '../EmojiPickerSheet';
import { UnicodeEmojiPickerPanel } from '../UnicodeEmojiPickerPanel';
import { EmojiPickerSearchField } from '../emoji-picker-search-field';
import { EmojiPickerTabs } from '../emoji-picker-tabs';
import * as platformFlags from '@/lib/platform';
import { overlayPresentation } from '@/services/presentation/overlays';

const mockPush = jest.fn();
const mockTrackBlurTarget = jest.fn();
const mockReadEmojiGroups = jest.fn();
let mockDeferOpen = false;
let mockKeyboardHeight = 0;

type TestPan = {
  isEnabled: boolean;
  isManual: boolean;
  touchesDown: TestTouchHandler;
  touchesMove: TestTouchHandler;
  update: (event: { translationY: number }) => void;
  end: (event: { translationY: number; velocityY: number }, completed: boolean) => void;
};
type TestTouchHandler = (
  event: { allTouches: { absoluteX: number; absoluteY: number }[] },
  manager: { fail: () => void; activate: () => void },
) => void;

jest.mock('@/lib/emoji/data', () => {
  const data = jest.requireActual<typeof import('@/lib/emoji/data')>('@/lib/emoji/data');
  return {
    get EMOJI_GROUPS() {
      mockReadEmojiGroups();
      return data.EMOJI_GROUPS;
    },
    ALL_EMOJI: data.ALL_EMOJI,
  };
});

jest.mock('expo-router', () => ({
  router: { push: (...args: unknown[]) => mockPush(...args) },
}));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

jest.mock('react-native-keyboard-controller', () => ({
  useReanimatedKeyboardAnimation: () => ({
    height: { value: mockKeyboardHeight },
    progress: { value: 0 },
  }),
}));

jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react') as typeof import('react');
  const { FlatList, View } = jest.requireActual('react-native') as typeof import('react-native');
  const timing = (value: number, _config?: unknown, completion?: (finished: boolean) => void) => {
    if (value === 0 && !mockDeferOpen) completion?.(true);
    else if (completion) setTimeout(() => completion(true), 16);
    return value;
  };
  return {
    __esModule: true,
    default: {
      View,
      FlatList,
    },
    LinearTransition: { duration: () => ({ easing: () => ({ reduceMotion: jest.fn() }) }) },
    ReduceMotion: { System: 'system' },
    Easing: {
      bezier: jest.fn(),
      cubic: jest.fn(),
      in: () => jest.fn(),
      out: () => jest.fn(),
    },
    FadeIn: { duration: () => undefined },
    runOnJS: (callback: (...args: unknown[]) => unknown) => callback,
    useAnimatedScrollHandler: (handler: unknown) => handler,
    useAnimatedStyle: (factory: () => unknown) => factory(),
    useSharedValue: (value: number) =>
      useRef({
        value,
        set(next: number) {
          this.value = next;
        },
      }).current,
    withTiming: timing,
  };
});

jest.mock('react-native-gesture-handler', () => {
  const { View } = jest.requireActual('react-native') as typeof import('react-native');
  function makeGesture() {
    const gesture = {
      isEnabled: true,
      isManual: false,
      touchesDown: jest.fn() as TestTouchHandler,
      touchesMove: jest.fn() as TestTouchHandler,
      update: jest.fn() as TestPan['update'],
      end: jest.fn() as TestPan['end'],
      enabled: (enabled: boolean) => {
        gesture.isEnabled = enabled;
        return gesture;
      },
      activeOffsetY: () => gesture,
      manualActivation: (isManual: boolean) => {
        gesture.isManual = isManual;
        return gesture;
      },
      onTouchesDown: (handler: TestTouchHandler) => {
        gesture.touchesDown = handler;
        return gesture;
      },
      onTouchesMove: (handler: TestTouchHandler) => {
        gesture.touchesMove = handler;
        return gesture;
      },
      onFinalize: () => gesture,
      onEnd: (end: TestPan['end']) => {
        gesture.end = end;
        return gesture;
      },
      onUpdate: (update: TestPan['update']) => {
        gesture.update = update;
        return gesture;
      },
      simultaneousWithExternalGesture: () => gesture,
    };
    return gesture;
  }
  return {
    Gesture: {
      Native: makeGesture,
      Pan: makeGesture,
      Simultaneous: (pan: TestPan) => ({ pan }),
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

jest.mock('@/components/common/AppText', () => ({
  AppText: jest.requireActual('react-native').Text,
}));
jest.mock('@/components/common/Toast', () => ({ Toast: () => null }));
jest.mock('@/components/common/SheetHeader', () => ({ SheetHeader: () => null }));

// Exercise the app-drawn presenter here. UIKit owns iOS scroll handoff and
// has separate native presenter coverage.
jest.mock('@/components/common/BottomSheetSurface', () =>
  jest.requireActual('@/components/common/BottomSheetSurface.tsx'),
);
jest.mock('@/theme/floating-separator', () => ({ useFloatingSeparatorColor: () => '#EEE' }));
jest.mock('@/theme', () => ({
  ThemeColorsContext: jest.requireActual('react').createContext(null),
  pointerActionMenuRadius: 20,
  sheetCornerRadius: 28,
  contentWidth: { sheet: 600 },
  desktopChrome: { titlebarHeight: 36 },
  emojiPickerLayout: { horizontalGutter: 16 },
  emojiSize: { desktopGrid: {}, grid: {} },
  radius: { lg: 12, md: 8, '2xl': 24 },
  useSurfaceShadow: () => ({}),
  useEffectiveColorScheme: () => 'light',
  spacing: { sm: 8, md: 12, lg: 16, xl: 20 },
  uiDensity: { segmentedControlHeight: 44 },
  useThemeColors: () => ({
    accent: '#000',
    accentSoft: '#000',
    background: '#fff',
    border: '#000',
    overlay: '#000',
    sheetBackdrop: '#000',
    sheetBackground: '#fff',
    surfaceElevated: '#fff',
    surfaceMuted: '#fff',
    text: '#000',
    textMuted: '#000',
  }),
}));

jest.mock('@/components/common/SegmentedControl', () => {
  const { useContext } = jest.requireActual<typeof import('react')>('react');
  const { ChromeBlurTarget } = jest.requireActual<
    typeof import('@/components/common/ChromeBlurTarget')
  >('@/components/common/ChromeBlurTarget');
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
  const { SheetBodyScrollContext } = jest.requireActual<
    typeof import('@/components/common/sheet-body-gestures')
  >('@/components/common/sheet-body-gestures');
  return {
    EmojiPickerPanel: ({ onOpenEmojiPacks }: { onOpenEmojiPacks: () => void }) => {
      const sheetScroll = React.useContext(SheetBodyScrollContext);
      return React.createElement(
        React.Fragment,
        null,
        React.createElement(Pressable, {
          accessibilityLabel: 'emoji.my_packs',
          onPress: onOpenEmojiPacks,
        }),
        sheetScroll?.renderList({ data: [], renderItem: () => null }),
      );
    },
  };
});

jest.mock('../emoji-picker-tabs', () => ({
  EmojiPickerTabs: () => null,
  UNICODE_EMOJI_CATEGORIES: [{ slug: 'smileys_emotion' }, { slug: 'flags' }],
}));

jest.mock('../emoji-picker-search-field', () => ({
  EmojiPickerSearchField: () => null,
}));

function mockPickerPlatform(os: 'ios' | 'android' | 'web') {
  jest.replaceProperty(Platform, 'OS', os);
  jest.replaceProperty(platformFlags, 'IS_IOS', os === 'ios');
  jest.replaceProperty(platformFlags, 'IS_ANDROID', os === 'android');
  jest.replaceProperty(platformFlags, 'IS_WEB', os === 'web');
}

describe('EmojiPickerSheet close navigation', () => {
  let renderer: ReactTestRenderer | null = null;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = null;
    mockPush.mockClear();
    mockTrackBlurTarget.mockClear();
    mockReadEmojiGroups.mockClear();
    mockDeferOpen = false;
    mockKeyboardHeight = 0;
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it.each([false, true])(
    'shows the picker chrome before the Unicode grid (Electron: %s)',
    (electron) => {
      jest.useFakeTimers();
      jest.replaceProperty(platformFlags, 'IS_ELECTRON', electron);
      mockDeferOpen = true;
      mockKeyboardHeight = electron ? 0 : -300;
      const scrollToIndex = jest.spyOn(FlatList.prototype, 'scrollToIndex');

      act(() => {
        renderer = create(
          <EmojiPickerSheet
            visible
            popoverAnchor={electron ? { x: 24, y: 48, width: 32, height: 32 } : undefined}
            onClose={() => {}}
            onSelect={() => {}}
          />,
        );
      });

      const root = renderer!.root;
      expect(root.findByType(Modal).props.visible).toBe(true);
      expect(root.findByType(EmojiPickerSearchField)).toBeDefined();
      expect(root.findByType(SegmentedControl)).toBeDefined();
      expect(root.findByType(ActivityIndicator)).toBeDefined();
      expect(root.findAllByType(FlatList)).toHaveLength(0);
      expect(mockReadEmojiGroups).not.toHaveBeenCalled();

      if (!electron) {
        const styles = root.findAllByType(View).map((view) => StyleSheet.flatten(view.props.style));
        expect(root.findByType(BottomSheet)).toBeDefined();
        expect(styles).toContainEqual(
          expect.objectContaining({
            transform: [{ translateY: Dimensions.get('window').height }],
          }),
        );
        expect(styles).toContainEqual(
          expect.objectContaining({ opacity: 0, position: 'absolute' }),
        );
        act(() => {
          jest.advanceTimersByTime(50);
        });
        expect(mockReadEmojiGroups).not.toHaveBeenCalled();
      }

      act(() => {
        root.findByType(EmojiPickerTabs).props.onSelectCategory('flags');
        if (!electron) root.findByType(Modal).props.onShow();
        jest.advanceTimersByTime(50);
      });

      expect(root.findByType(EmojiPickerTabs).props.activeCategory).toBe('flags');
      const rows = root.findByType(FlatList).props.data as { type: string; slug: string }[];
      const flagsIndex = rows.findIndex((row) => row.type === 'header' && row.slug === 'flags');
      expect(flagsIndex).toBeGreaterThan(0);
      expect(scrollToIndex).toHaveBeenCalledWith({ index: flagsIndex, animated: false });
      expect(root.findAllByType(ActivityIndicator)).toHaveLength(0);
      expect(mockReadEmojiGroups).toHaveBeenCalledTimes(1);
    },
  );

  it('cancels the scheduled grid if the floating picker closes before it paints', () => {
    jest.useFakeTimers();
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', true);
    const props = {
      popoverAnchor: { x: 24, y: 48, width: 32, height: 32 },
      onClose: jest.fn(),
      onClosed: jest.fn(),
      onSelect: jest.fn(),
    };

    act(() => {
      renderer = create(<EmojiPickerSheet {...props} visible />);
    });
    expect(renderer!.root.findByType(FloatingMaterial).props.cornerRadius).toBe(20);
    act(() => {
      renderer!.update(<EmojiPickerSheet {...props} visible={false} />);
    });
    act(() => {
      jest.runAllTimers();
    });

    expect(props.onClosed).toHaveBeenCalledTimes(1);
    expect(mockReadEmojiGroups).not.toHaveBeenCalled();
    expect(renderer!.toJSON()).toBeNull();
  });

  it('cancels the shared sheet entrance if the picker closes before it starts', () => {
    jest.useFakeTimers();
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const props = { onClose: jest.fn(), onClosed: jest.fn(), onSelect: jest.fn() };
    act(() => {
      renderer = create(<EmojiPickerSheet {...props} visible />);
    });
    act(() => {
      renderer!.root.findByType(Modal).props.onShow();
    });
    act(() => {
      renderer!.update(<EmojiPickerSheet {...props} visible={false} />);
    });
    act(() => {
      jest.runAllTimers();
    });

    expect(mockReadEmojiGroups).not.toHaveBeenCalled();
    expect(props.onClosed).toHaveBeenCalledTimes(1);
    expect(renderer!.toJSON()).toBeNull();
  });

  it.each([false, true])('ignores an old exit completion after reopening (drag: %s)', (drag) => {
    jest.useFakeTimers();
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const props = { onClose: jest.fn(), onClosed: jest.fn(), onSelect: jest.fn() };
    act(() => {
      renderer = create(<EmojiPickerSheet {...props} visible />);
    });
    const root = renderer!.root;
    act(() => {
      root.findByType(Modal).props.onShow();
      jest.runAllTimers();
    });
    if (drag) {
      const pan = root.findAllByType(View).find((view) => view.props.gesture)!.props
        .gesture as TestPan;
      act(() => {
        pan.update({ translationY: 140 });
        pan.end({ translationY: 140, velocityY: 0 }, true);
      });
    }
    act(() => {
      renderer!.update(<EmojiPickerSheet {...props} visible={false} />);
    });
    act(() => {
      jest.advanceTimersByTime(15);
    });
    act(() => {
      renderer!.update(<EmojiPickerSheet {...props} visible />);
    });
    act(() => {
      jest.runAllTimers();
    });

    expect(props.onClosed).not.toHaveBeenCalled();
    expect(root.findByType(Modal).props.visible).toBe(true);

    act(() => {
      renderer!.update(<EmojiPickerSheet {...props} visible={false} />);
    });
    act(() => {
      jest.runAllTimers();
    });
    expect(props.onClosed).toHaveBeenCalledTimes(1);
  });

  it('lets a downward drag on the empty search result close the sheet', () => {
    jest.useFakeTimers();
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const onClose = jest.fn();
    act(() => {
      renderer = create(<EmojiPickerSheet visible onClose={onClose} onSelect={() => {}} />);
    });
    const root = renderer!.root;
    act(() => {
      root.findByType(Modal).props.onShow();
      jest.runAllTimers();
      root.findByType(EmojiPickerSearchField).props.onChangeText('not an emoji 892154');
    });
    act(() => {
      jest.advanceTimersByTime(200);
    });

    const emptyResultRegion = root
      .findAllByType(View)
      .find(
        (view) =>
          view.props.gesture &&
          view.findAllByType(Text).some((node) => node.props.children === 'chat.emoji.none'),
      );
    const pan = emptyResultRegion!.props.gesture as TestPan;
    expect(pan.isEnabled).toBe(true);
    act(() => {
      pan.update({ translationY: 140 });
      pan.end({ translationY: 140, velocityY: 0 }, true);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['ios', 'android'] as const)(
    'shares the %s category heading style with the inline picker',
    (platform) => {
      mockPickerPlatform(platform);
      jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
      const onSelect = jest.fn();
      const render = (width: number) => (
        <UnicodeEmojiPickerPanel width={width} bottomInset={98} onSelect={onSelect} />
      );
      act(() => {
        renderer = create(render(382));
      });
      const root = renderer!.root;
      const list = root.findByType(FlatList);
      const header = list.props.renderItem({ item: list.props.data[0] });
      const isGlass = platform === 'ios';
      expect(root.findByType(EmojiPickerTabs).props.showSeparator).toBe(!isGlass);
      expect(list.props.contentContainerStyle.paddingBottom).toBe(98);
      expect(StyleSheet.flatten(header.props.style).backgroundColor === undefined).toBe(isGlass);
      if (isGlass) expect(list.props.stickyHeaderIndices).toBeUndefined();
      else expect(list.props.stickyHeaderIndices).toContain(0);
      expect(list.props.data[1].emojis).toHaveLength(7);
      act(() => {
        renderer!.update(render(466));
      });
      expect(root.findByType(FlatList).props.data[1].emojis).toHaveLength(9);
    },
  );

  it('keeps iOS category headings in the scroll flow without an extra separator', () => {
    jest.useFakeTimers();
    mockPickerPlatform('ios');
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    act(() => {
      renderer = create(<EmojiPickerSheet visible onClose={jest.fn()} onSelect={jest.fn()} />);
    });
    const root = renderer!.root;
    act(() => {
      root.findByType(Modal).props.onShow();
      jest.runAllTimers();
    });
    const list = root.findByType(FlatList);
    expect(list.props.stickyHeaderIndices).toBeUndefined();
    expect(list.props.data[0].type).toBe('header');
    expect(root.findByType(EmojiPickerTabs).props.showSeparator).toBe(false);
  });

  it('moves the last emoji row and the floating switch together when the sheet inset changes', () => {
    jest.useFakeTimers();
    mockPickerPlatform('ios');
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    act(() => {
      renderer = create(<EmojiPickerSheet visible onClose={jest.fn()} onSelect={jest.fn()} />);
    });
    const root = renderer!.root;
    act(() => {
      root.findByType(Modal).props.onShow();
      jest.runAllTimers();
    });
    const padding = () =>
      StyleSheet.flatten(root.findByType(FlatList).props.contentContainerStyle).paddingBottom;
    const bottom = () => StyleSheet.flatten(root.findByType(SegmentedControl).props.style).bottom;
    const clearance = padding() - bottom();
    expect(bottom()).toBe(16);
    for (const [inset, expected] of [
      [34, 34],
      [8, 16],
      [0, 16],
    ]) {
      act(() => {
        root.findByType(BottomSheet).props.onScrollOverlayInsetChange(inset);
      });
      expect(bottom()).toBe(expected);
      expect(padding()).toBe(clearance + expected);
    }
  });

  it('restores the Android category list in a fresh native list after clearing search', () => {
    jest.useFakeTimers();
    mockPickerPlatform('android');
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    mockKeyboardHeight = -300;
    const props = { visible: true, onClose: jest.fn(), onSelect: jest.fn() };
    act(() => {
      renderer = create(<EmojiPickerSheet {...props} />);
    });
    const root = renderer!.root;
    act(() => {
      root.findByType(Modal).props.onShow();
      jest.runAllTimers();
      root.findByType(EmojiPickerSearchField).props.onChangeText('heart');
    });
    act(() => {
      jest.advanceTimersByTime(200);
    });

    const searchList = root.findByType(FlatList);
    const searchListInstance = searchList.instance;
    expect(searchList.props.stickyHeaderIndices).toBeUndefined();
    expect(searchList.props.removeClippedSubviews).toBe(false);

    act(() => {
      mockKeyboardHeight = 0;
      renderer!.update(<EmojiPickerSheet {...props} />);
    });
    expect(root.findByType(FlatList).instance).toBe(searchListInstance);

    act(() => {
      root.findByType(EmojiPickerSearchField).props.onChangeText('');
    });

    const categoryList = root.findByType(FlatList);
    expect(categoryList.instance).not.toBe(searchListInstance);
    expect(categoryList.props.stickyHeaderIndices).toContain(0);
    expect(categoryList.props.removeClippedSubviews).toBe(false);
  });

  it.each([
    ['android', 'unicode'],
    ['android', 'restored search'],
    ['android', 'custom'],
    ['web', 'unicode'],
    ['web', 'custom'],
  ] as const)('lets a fresh downward drag on %s close the %s list', (platform, scenario) => {
    const restoreSearch = scenario === 'restored search';
    const initialMode = restoreSearch ? 'unicode' : scenario;
    jest.useFakeTimers();
    mockPickerPlatform(platform);
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const onClose = jest.fn();
    act(() => {
      renderer = create(
        <EmojiPickerSheet
          visible
          initialMode={initialMode}
          onClose={onClose}
          onSelect={() => {}}
        />,
      );
    });
    const root = renderer!.root;
    act(() => {
      root.findByType(Modal).props.onShow();
      jest.runAllTimers();
    });

    if (restoreSearch) {
      act(() => {
        root.findByType(EmojiPickerSearchField).props.onChangeText('unicorn');
      });
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(root.findByType(FlatList).props.data).toHaveLength(1);
      act(() => {
        root.findByType(SegmentedControl).props.onChange('custom');
      });
      act(() => {
        root.findByType(FlatList).props.onScroll({ contentOffset: { y: 160 } });
      });
      act(() => {
        root.findByType(SegmentedControl).props.onChange('unicode');
      });
      expect(root.findByType(EmojiPickerSearchField).props.value).toBe('unicorn');
    }

    const listRegion = root
      .findAllByType(View)
      .find(
        (view) =>
          (view.props.gesture?.isManual || view.props.gesture?.pan) &&
          view.findAllByType(FlatList).length > 0,
      );
    const gesture = listRegion!.props.gesture;
    expect(Boolean(gesture.pan)).toBe(platform !== 'android');
    const pan = (gesture.pan ?? gesture) as TestPan;
    const manager = { fail: jest.fn(), activate: jest.fn() };
    const touch = (absoluteY: number) => ({ allTouches: [{ absoluteX: 100, absoluteY }] });
    expect(pan.isEnabled).toBe(true);
    act(() => {
      pan.touchesDown(touch(100), manager);
      pan.touchesMove(touch(80), manager);
      pan.touchesMove(touch(240), manager);
    });
    expect(manager.fail).toHaveBeenCalledTimes(1);
    expect(manager.activate).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      pan.touchesDown(touch(100), manager);
      pan.touchesMove(touch(240), manager);
      pan.update({ translationY: 140 });
      pan.end({ translationY: 140, velocityY: 0 }, true);
    });
    expect(manager.activate).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('enables dragging after the entrance and tracks the finger with the keyboard open', () => {
    jest.useFakeTimers();
    jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    mockDeferOpen = true;
    mockKeyboardHeight = -300;
    const props = { visible: true, onClose: jest.fn(), onSelect: jest.fn() };
    act(() => {
      renderer = create(<EmojiPickerSheet {...props} />);
    });

    const root = renderer!.root;
    const headerPan = () =>
      root.findAllByType(View).find((view) => view.props.gesture)!.props.gesture as TestPan;
    const cardTranslation = () => {
      const styles = root.findAllByType(View).map((view) => StyleSheet.flatten(view.props.style));
      return styles.find((style) => style?.transform)?.transform[0].translateY;
    };

    act(() => {
      root.findByType(Modal).props.onShow();
    });
    expect(headerPan().isEnabled).toBe(false);
    expect(root.findByType(ActivityIndicator)).toBeDefined();

    act(() => {
      jest.advanceTimersByTime(50);
    });
    expect(headerPan().isEnabled).toBe(true);
    expect(root.findByType(FlatList)).toBeDefined();
    expect(cardTranslation()).toBe(-300);

    act(() => {
      headerPan().update({ translationY: 60 });
      renderer!.update(<EmojiPickerSheet {...props} />);
    });
    expect(cardTranslation()).toBe(-240);

    act(() => {
      headerPan().end({ translationY: 60, velocityY: 0 }, true);
      renderer!.update(<EmojiPickerSheet {...props} />);
    });
    expect(cardTranslation()).toBe(-300);
    expect(props.onClose).not.toHaveBeenCalled();

    act(() => {
      headerPan().update({ translationY: 140 });
      headerPan().end({ translationY: 140, velocityY: 0 }, true);
      renderer!.update(<EmojiPickerSheet {...props} />);
    });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(cardTranslation()).toBeGreaterThan(300);
  });

  it.each([
    {
      electron: false,
      anchored: false,
      corners: { borderTopLeftRadius: 28, borderTopRightRadius: 28 },
    },
    { electron: true, anchored: true, corners: { borderRadius: 20 } },
    {
      electron: true,
      anchored: false,
      corners: { borderTopLeftRadius: 28, borderTopRightRadius: 28 },
    },
  ])(
    'uses the presentation corner radius (Electron: $electron, anchored: $anchored)',
    ({ electron, anchored, corners }) => {
      jest.useFakeTimers();
      jest.replaceProperty(platformFlags, 'IS_ELECTRON', electron);
      act(() => {
        renderer = create(
          <EmojiPickerSheet
            visible
            initialMode="custom"
            popoverAnchor={anchored ? { x: 24, y: 48, width: 32, height: 32 } : undefined}
            onClose={() => {}}
            onSelect={() => {}}
          />,
        );
      });

      const cardStyles = renderer!.root
        .findAllByType(View)
        .map((view) => StyleSheet.flatten(view.props.style));
      expect(cardStyles).toContainEqual(expect.objectContaining(corners));
    },
  );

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
      renderer!.root.findByType(Modal).props.onShow();
      jest.runAllTimers();
    });

    expect(renderer!.root.findByType(SegmentedControl).props).toMatchObject({
      compact: true,
      overContent: true,
    });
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

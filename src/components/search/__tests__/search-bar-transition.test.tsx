import { createRef, useState } from 'react';
import { KeyboardController, useKeyboardHandler } from 'react-native-keyboard-controller';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform, StyleSheet, TextInput, View } from 'react-native';

import { AppScreen } from '@/components/common/AppScreen';
import { SearchRowLayout } from '@/components/common/SearchRowLayout';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { FloatingMaterial, GlassSurface } from '@/components/common/FloatingMaterial';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { InputClearButton } from '@/components/common/InputClearButton';

import { GlobalSearch } from '../GlobalSearch';
import { GlobalSearchResults } from '../GlobalSearchResults';
import { PageSearch } from '../PageSearch';
import { SearchBar } from '../SearchBar';
import { TabSearchChrome } from '../tab-search-chrome';

jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
jest.mock('react-native/Libraries/ReactNative/RendererProxy', () => ({
  ...jest.requireActual('react-native/Libraries/ReactNative/RendererProxy'),
  findNodeHandle: () => 42,
}));
const mockShowIfFocused = jest.fn(async (_viewTag: number) => {});
jest.mock('expo-modules-core', () => {
  const actual = jest.requireActual<typeof import('expo-modules-core')>('expo-modules-core');
  return {
    ...actual,
    requireOptionalNativeModule: (name: string) =>
      name === 'ExpoInputKeyboard'
        ? { showIfFocusedAsync: (viewTag: number) => mockShowIfFocused(viewTag) }
        : actual.requireOptionalNativeModule(name),
  };
});
jest.mock('lucide-react-native/icons/search', () => () => null, { virtual: true });
jest.mock('lucide-react-native/icons/x', () => () => null, { virtual: true });
jest.mock('react-native-reanimated', () => {
  const transition = { duration: () => transition };
  return {
    __esModule: true,
    default: { View: 'Animated.View' },
    useAnimatedStyle: (factory: () => object) => factory(),
    withTiming: (value: number) => value,
    useSharedValue: (value: number) => {
      const state = jest.requireActual<typeof import('react')>('react').useRef(value);
      return {
        get: () => state.current,
        set: (next: number) => {
          state.current = next;
        },
      };
    },
    FadeIn: transition,
    LinearTransition: transition,
  };
});
jest.mock('@/components/common/AppScreen', () => ({
  AppScreen: ({
    children,
    floatingHeader,
  }: {
    children: React.ReactNode;
    floatingHeader?: React.ReactNode;
  }) => (
    <>
      {children}
      {floatingHeader}
    </>
  ),
}));
jest.mock('@/components/common/ChromeBackdrop', () => ({ ChromeBackdrop: () => null }));
jest.mock('@/components/common/FloatingIconButton', () => ({ FloatingIconButton: () => null }));
jest.mock('@/components/search/GlobalSearchResults', () => ({ GlobalSearchResults: () => null }));
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardController: { isVisible: jest.fn(() => false), state: jest.fn() },
  useKeyboardHandler: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
let mockIsIOS = false;
let mockIsElectron = false;
jest.mock('@/lib/platform', () => ({
  get IS_ANDROID() {
    return (
      jest.requireActual('react-native').Platform.OS === 'android' && !mockIsIOS && !mockIsElectron
    );
  },
  get IS_IOS() {
    return mockIsIOS;
  },
  get IS_ELECTRON() {
    return mockIsElectron;
  },
}));
jest.mock('@/theme', () => ({
  headerHeight: 52,
  radius: { md: 12, full: 9999 },
  iconStrokeWidth: { default: 1.5 },
  searchFieldLayout: {
    iconSize: 18,
    accessorySize: 24,
    gap: 8,
    paddingHorizontal: 12,
    actionOffset: 4,
    borderWidth: 1,
  },
  spacing: { sm: 8, lg: 16 },
  typography: { body: { fontSize: 16, lineHeight: 20, fontFamily: undefined } },
  uiDensity: { searchBarHeight: 40 },
  useEffectiveColorScheme: () => 'dark',
  useThemeColors: () => ({
    accent: 'accent',
    background: 'background',
    border: 'border',
    surfaceElevated: 'surface-elevated',
    text: 'text',
    textMuted: 'text-muted',
  }),
}));

describe('SearchBar transition', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => jest.useFakeTimers());

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockIsIOS = false;
    mockIsElectron = false;
    jest.mocked(KeyboardController.isVisible).mockReturnValue(false);
    jest.useRealTimers();
  });

  it('retains its text input while switching between resting and editable modes', () => {
    const onChangeText = jest.fn();
    const onPress = jest.fn();

    act(() => {
      renderer = create(
        <SearchBar value="" onChangeText={onChangeText} placeholder="Search" onPress={onPress} />,
      );
    });

    const restingInput = renderer!.root.findByType(TextInput);
    expect(restingInput.props.editable).toBe(false);
    const fieldStyle = () =>
      StyleSheet.flatten(
        renderer!.root.findByType(SearchRowLayout).findAllByType(View)[0].props.style,
      );
    const restingStyle = fieldStyle();
    expect(restingStyle).toMatchObject({ height: 40, paddingHorizontal: 13, borderRadius: 9999 });
    const material = renderer!.root.findByType(FloatingMaterial);

    act(() => {
      renderer!.update(<SearchBar value="" onChangeText={onChangeText} placeholder="Search" />);
      jest.runOnlyPendingTimers();
    });

    const editableInput = renderer!.root.findByType(TextInput);
    expect(editableInput).toBe(restingInput);
    expect(editableInput.props.editable).toBe(true);
    expect(fieldStyle()).toEqual(restingStyle);
    expect(renderer!.root.findByType(FloatingMaterial)).toBe(material);

    act(() => {
      renderer!.update(
        <SearchBar value="" onChangeText={onChangeText} placeholder="Search" onPress={onPress} />,
      );
      jest.runOnlyPendingTimers();
    });

    expect(renderer!.root.findByType(TextInput)).toBe(restingInput);
    expect(renderer!.root.findByType(TextInput).props.editable).toBe(false);
  });

  it('shows the focus border without replacing the field', () => {
    act(() => {
      renderer = create(<SearchBar value="" onChangeText={jest.fn()} placeholder="Search" />);
    });

    const input = renderer!.root.findByType(TextInput);
    const findFocusBorders = () =>
      renderer!.root.findAll(
        (node) =>
          Array.isArray(node.props.style) &&
          node.props.style.some(
            (style: { borderColor?: string } | undefined) => style?.borderColor === 'accent',
          ) &&
          node.props.entering,
      );

    expect(findFocusBorders()).toHaveLength(0);
    act(() => void input.props.onFocus());
    expect(findFocusBorders()).toHaveLength(1);
    expect(StyleSheet.flatten(findFocusBorders()[0].props.style).borderRadius).toBe(9999);
    expect(findFocusBorders()[0].props.exiting).toBeUndefined();
  });

  it('leaves the iOS focus and outline appearance to the glass material', () => {
    mockIsIOS = true;
    act(() => {
      renderer = create(<SearchBar value="" onChangeText={jest.fn()} />);
    });

    const root = renderer!.root;
    const shell = root.findByType(SearchRowLayout).findAllByType(View)[0];
    expect(StyleSheet.flatten(shell.props.style).borderWidth).toBeUndefined();
    expect(root.findByType(GlassSurface)).toBeTruthy();
    act(() => void root.findByType(TextInput).props.onFocus());
    expect(root.findAll((node) => node.props.entering)).toHaveLength(0);
  });

  it('opens an editable bottom dock and restores the existing inbox on close', () => {
    const inputRef = createRef<TextInput>();
    function InboxSearch() {
      const [active, setActive] = useState(false);
      return (
        <GlobalSearch
          accountPubkey="account"
          active={active}
          bottomInset={34}
          focused
          inputRef={inputRef}
          onActivate={() => setActive(true)}
          onClose={() => setActive(false)}
        >
          <View testID="inbox" onTouchEnd={() => setActive(true)} />
        </GlobalSearch>
      );
    }
    act(() => {
      renderer = create(<InboxSearch />);
    });
    const root = renderer!.root;
    const inbox = root.findByProps({ testID: 'inbox' });
    expect(root.findAllByType(TextInput)).toHaveLength(0);

    act(() => {
      inbox.props.onTouchEnd();
    });
    const input = root.findByType(TextInput);
    const close = root.findByType(FloatingIconButton);
    expect(input.props.editable).toBe(true);
    expect(close.props).toMatchObject({
      accessibilityLabel: 'search.cancel',
      size: 40,
      variant: 'floating',
    });
    act(() => {
      input.props.onChangeText('hello');
    });
    expect(root.findByType(TextInput)).toBe(input);
    expect(root.findByType(GlobalSearchResults).props).toMatchObject({
      query: 'hello',
      topClearance: 8,
    });
    expect(root.findAllByType(InputClearButton)).toHaveLength(0);

    act(() => {
      close.props.onPress();
    });
    expect(root.findAllByType(TextInput)).toHaveLength(0);
    expect(root.findByProps({ testID: 'inbox' })).toBe(inbox);
  });

  it('restores iOS tab results without taking focus until the next activation', () => {
    mockIsIOS = true;
    const os = jest.replaceProperty(Platform, 'OS', 'ios');
    const focus = jest.mocked(TextInput.prototype.focus).mockClear();
    const search = (active: boolean) => (
      <PageSearch
        active={active}
        focused
        tab
        query="maya"
        onChangeText={jest.fn()}
        onActivate={jest.fn()}
        onClose={jest.fn()}
        renderResults={() => null}
      >
        <View />
      </PageSearch>
    );
    try {
      act(() => {
        renderer = create(search(true));
      });
      expect(focus).not.toHaveBeenCalled();
      act(() => renderer!.update(search(false)));
      act(() => renderer!.update(search(true)));
      expect(focus).toHaveBeenCalledTimes(1);
    } finally {
      focus.mockClear();
      os.restore();
    }
  });

  it('focuses the Android field after mounting and cancels focus when search closes', () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    const focus = jest.mocked(TextInput.prototype.focus).mockClear();
    const renderSearch = (active: boolean, focused = true, autoFocus = true) => (
      <PageSearch
        active={active}
        focused={focused}
        autoFocus={autoFocus}
        query=""
        onChangeText={jest.fn()}
        onActivate={jest.fn()}
        onClose={jest.fn()}
        renderResults={() => null}
      >
        <View />
      </PageSearch>
    );
    try {
      act(() => {
        renderer = create(renderSearch(false));
      });
      act(() => {
        renderer!.update(renderSearch(true));
      });
      expect(focus).not.toHaveBeenCalled();
      act(() => {
        renderer!.update(renderSearch(false));
      });
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(focus).not.toHaveBeenCalled();

      act(() => {
        renderer!.update(renderSearch(true));
      });
      expect(focus).not.toHaveBeenCalled();
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(focus).toHaveBeenCalledTimes(1);

      act(() => {
        renderer!.update(renderSearch(false));
      });
      act(() => {
        renderer!.update(renderSearch(true));
      });
      act(() => {
        renderer!.update(renderSearch(true, false));
      });
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(focus).toHaveBeenCalledTimes(1);

      act(() => {
        renderer!.update(renderSearch(true, true, false));
      });
      act(() => {
        jest.advanceTimersByTime(16);
      });
      expect(focus).toHaveBeenCalledTimes(1);
    } finally {
      focus.mockClear();
      os.restore();
    }
  });

  it.each(['not shown', 'shown', 'closed', 'focus moved'] as const)(
    'retries the Android keyboard only for the active focused input when %s',
    (status) => {
      const os = jest.replaceProperty(Platform, 'OS', 'android');
      const isFocused = jest.spyOn(TextInput.prototype, 'isFocused').mockReturnValue(true);
      const keyboardVisible = jest.mocked(KeyboardController.isVisible);
      mockShowIfFocused.mockClear();
      const renderSearch = (active: boolean) => (
        <PageSearch
          active={active}
          focused
          query=""
          onChangeText={jest.fn()}
          onActivate={jest.fn()}
          onClose={jest.fn()}
          renderResults={() => null}
        >
          <View />
        </PageSearch>
      );
      try {
        act(() => {
          renderer = create(renderSearch(true));
        });
        act(() => {
          jest.advanceTimersByTime(16);
        });
        expect(mockShowIfFocused).not.toHaveBeenCalled();

        if (status === 'shown') keyboardVisible.mockReturnValue(true);
        if (status === 'closed')
          act(() => {
            renderer!.update(renderSearch(false));
          });
        if (status === 'focus moved') isFocused.mockReturnValue(false);
        act(() => {
          jest.advanceTimersByTime(150);
        });

        if (status === 'not shown') expect(mockShowIfFocused.mock.calls).toEqual([[42]]);
        else expect(mockShowIfFocused).not.toHaveBeenCalled();
      } finally {
        keyboardVisible.mockReturnValue(false);
        isFocused.mockRestore();
        os.restore();
      }
    },
  );

  it('follows keyboard movement without reserving result space until it settles', () => {
    const renderResults = jest.fn<null, [React.ReactElement]>(() => null);
    const renderSearch = () => (
      <PageSearch
        active
        focused
        bottomInset={34}
        query=""
        onChangeText={jest.fn()}
        onActivate={jest.fn()}
        onClose={jest.fn()}
        renderResults={renderResults}
      >
        <View />
      </PageSearch>
    );
    act(() => {
      renderer = create(renderSearch());
    });
    const pane = renderer!.root.findByType(AppScreen);
    const dock = pane.findByProps({ testID: 'page-search-dock' });
    expect(StyleSheet.flatten(dock.props.style)).toMatchObject({ start: 0, end: 0 });
    const dockStyle = () =>
      StyleSheet.flatten(renderer!.root.findByProps({ testID: 'page-search-dock' }).props.style);
    const footerHeight = () => {
      const footer = renderResults.mock.lastCall?.[0] as React.ReactElement<{
        style: { height: number };
      }>;
      return footer.props.style.height;
    };
    const events = jest.mocked(useKeyboardHandler).mock.lastCall![0];
    const frame = { height: 260, progress: 1, duration: 250, target: 1 };
    expect(dockStyle()).toMatchObject({ bottom: 8, transform: [{ translateY: -34 }] });
    expect(footerHeight()).toBe(90);

    act(() => {
      events.onMove?.(frame);
      renderer!.update(renderSearch());
    });
    expect(dockStyle().transform).toEqual([{ translateY: -260 }]);
    expect(footerHeight()).toBe(90);

    act(() => {
      events.onEnd?.(frame);
      renderer!.update(renderSearch());
    });
    expect(footerHeight()).toBe(316);
    act(() => {
      events.onInteractive?.({ ...frame, height: 20 });
      renderer!.update(renderSearch());
    });
    expect(dockStyle().transform).toEqual([{ translateY: -34 }]);
  });

  it('opens and closes Electron search in the title row without a keyboard dock', () => {
    mockIsElectron = true;
    jest.mocked(useKeyboardHandler).mockClear();
    const close = jest.fn();
    const renderResults = jest.fn<null, [React.ReactElement, number]>(() => null);
    const renderSearch = (active: boolean) => (
      <PageSearch
        active={active}
        focused
        bottomInset={12}
        query="test"
        onChangeText={jest.fn()}
        onActivate={jest.fn()}
        onClose={close}
        renderResults={renderResults}
      >
        <View />
      </PageSearch>
    );
    act(() => {
      renderer = create(renderSearch(true));
    });
    const dock = renderer!.root.findByProps({ testID: 'page-search-dock' });
    expect(StyleSheet.flatten(dock.props.style)).toMatchObject({
      top: 0,
      height: 52,
      justifyContent: 'center',
    });
    expect(StyleSheet.flatten(dock.props.style).bottom).toBeUndefined();
    expect(dock.findByType(ChromeBackdrop).props).toMatchObject({
      scrollbarOcclusion: 'top',
      floatingFadeHeight: 52,
    });
    expect(renderResults.mock.lastCall?.[0]).toMatchObject({ props: { style: { height: 12 } } });
    expect(renderResults.mock.lastCall?.[1]).toBe(60);
    expect(useKeyboardHandler).not.toHaveBeenCalled();
    act(() => {
      dock.findByType(FloatingIconButton).props.onPress();
    });
    expect(close).toHaveBeenCalledTimes(1);
    act(() => {
      renderer!.update(renderSearch(false));
    });
    expect(renderer!.root.findAllByProps({ testID: 'page-search-dock' })).toHaveLength(0);
  });

  it('positions a newly opened search above an already visible keyboard without a new movement event', () => {
    const surface = (active: boolean) => (
      <PageSearch
        active={active}
        focused
        bottomInset={34}
        query=""
        onChangeText={jest.fn()}
        onActivate={jest.fn()}
        onClose={jest.fn()}
        renderResults={(footer) => <View testID="search-results">{footer}</View>}
      >
        <View />
      </PageSearch>
    );
    act(() => {
      renderer = create(surface(false));
    });
    jest.mocked(KeyboardController.isVisible).mockReturnValue(true);
    jest.mocked(KeyboardController.state).mockReturnValue({
      height: 260,
      duration: 0,
      target: 1,
      timestamp: 0,
      type: 'default',
      appearance: 'dark',
    });
    act(() => {
      renderer!.update(surface(true));
    });

    const dock = renderer!.root.findByProps({ testID: 'page-search-dock' });
    const results = renderer!.root.findByProps({ testID: 'search-results' });
    expect(StyleSheet.flatten(dock.props.style).transform).toEqual([{ translateY: -260 }]);
    expect(results.props.children.props.style.height).toBe(316);
  });

  it.each([false, true])(
    'keeps Electron tabs visible and restores mobile tabs on blur (desktop=%s)',
    (desktop) => {
      mockIsElectron = desktop;
      const close = jest.fn();
      const renderResults = jest.fn<null, [React.ReactElement, number]>(() => null);
      function Tabs({ focused, mounted }: { focused: boolean; mounted: boolean }) {
        const [owner, setOwner] = useState<symbol | null>(null);
        return (
          <TabSearchChrome.Provider value={{ setOwner, bottomInset: 34 }}>
            {!owner ? <View testID="tabs" /> : null}
            {mounted ? (
              <PageSearch
                active
                tab
                focused={focused}
                query=""
                onChangeText={() => {}}
                onActivate={() => {}}
                onClose={close}
                renderResults={renderResults}
              >
                <View />
              </PageSearch>
            ) : null}
          </TabSearchChrome.Provider>
        );
      }
      act(() => {
        renderer = create(<Tabs focused mounted />);
      });
      const chrome = () => renderer!.root.findAllByProps({ testID: 'tabs' });
      expect(chrome().length > 0).toBe(desktop);
      if (desktop) {
        expect(renderResults.mock.lastCall?.[0]).toMatchObject({
          props: { style: { height: 58 } },
        });
      }
      act(() => renderer!.update(<Tabs focused={false} mounted />));
      expect(close).toHaveBeenCalledTimes(1);
      expect(chrome().length).toBeGreaterThan(0);
      act(() => renderer!.update(<Tabs focused mounted />));
      expect(chrome().length > 0).toBe(desktop);
      act(() => renderer!.update(<Tabs focused mounted={false} />));
      expect(chrome().length).toBeGreaterThan(0);
    },
  );
});

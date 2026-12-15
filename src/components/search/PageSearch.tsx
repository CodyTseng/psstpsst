import { usePageGutter } from '@/hooks/use-header-top-inset';
import { requireOptionalNativeModule } from 'expo-modules-core';
import {
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react';
import { BackHandler, findNodeHandle, StyleSheet, type TextInput, View } from 'react-native';
import { KeyboardController, useKeyboardHandler } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen } from '@/components/common/AppScreen';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { SEARCH_BAR_SCREEN_GUTTER } from '@/components/search/SearchBar';
import { SearchTransition } from '@/components/search/SearchTransition';
import { getFloatingTabBarLayout } from '@/lib/layout/bottom-chrome';
import { IS_ANDROID, IS_ELECTRON, IS_IOS } from '@/lib/platform';
import { headerHeight, spacing, uiDensity, useThemeColors } from '@/theme';

import { SearchDockRow } from './SearchDockRow';
import { useTabSearchChrome } from './tab-search-chrome';

const ANDROID_IME_RETRY_MS = 100;
const inputKeyboard = requireOptionalNativeModule<{
  showIfFocusedAsync: (viewTag: number) => Promise<void>;
}>('ExpoInputKeyboard');

type ResultsProps = {
  bottomInset?: number;
  renderResults: (footer: ReactElement, topClearance: number) => ReactNode;
};

type SearchSurfaceProps = ResultsProps & {
  inputRef: RefObject<TextInput | null>;
  query: string;
  onChangeText: (text: string) => void;
  placeholder?: string;
  onSubmitEditing?: () => void;
  onClose: () => void;
};

export function PageSearch({
  active,
  focused,
  tab = false,
  closeOnBlur,
  onActivate,
  onRefocus,
  children,
  inputRef,
  bottomInset,
  query,
  onChangeText,
  placeholder,
  onSubmitEditing,
  onClose,
  renderResults,
  autoFocus = true,
}: Omit<SearchSurfaceProps, 'inputRef'> & {
  active: boolean;
  focused: boolean;
  tab?: boolean;
  closeOnBlur?: boolean;
  onActivate: () => void;
  onRefocus?: () => void;
  children: ReactNode;
  inputRef?: RefObject<TextInput | null>;
  autoFocus?: boolean;
}) {
  const c = useThemeColors();
  const tabInset = useTabSearchChrome(!IS_ELECTRON && tab && active && focused);
  const searchBottomInset = bottomInset ?? (tab ? tabInset : undefined);
  const resultsBottomInset =
    IS_ELECTRON && tab
      ? Math.max(searchBottomInset ?? 0, getFloatingTabBarLayout(tabInset ?? 0).height)
      : searchBottomInset;
  const localInput = useRef<TextInput>(null);
  const fieldRef = inputRef ?? localInput;
  // Remounting a restored tab during rotation must not take keyboard focus
  // away from the detail. A fresh search still opens the keyboard.
  const restoredTab = useRef(IS_IOS && tab && active);
  const SearchSurface = IS_ELECTRON ? DesktopSearchSurface : KeyboardSearchSurface;

  useEffect(() => {
    if (!active) restoredTab.current = false;
    if (!active || !focused || !autoFocus || restoredTab.current) return;
    if (IS_ANDROID) {
      let retry: ReturnType<typeof setTimeout> | undefined;
      const frame = requestAnimationFrame(() => {
        const input = fieldRef.current;
        if (!input) return;
        input.focus();
        // Android can focus the field before the IME starts serving it.
        retry = setTimeout(() => {
          if (fieldRef.current !== input || !input.isFocused() || KeyboardController.isVisible())
            return;
          const viewTag = findNodeHandle(input);
          if (viewTag != null) void inputKeyboard?.showIfFocusedAsync(viewTag).catch(() => {});
        }, ANDROID_IME_RETRY_MS);
      });
      return () => {
        cancelAnimationFrame(frame);
        clearTimeout(retry);
      };
    }
    fieldRef.current?.focus();
  }, [active, autoFocus, fieldRef, focused]);

  useEffect(() => {
    if (!active || !focused || !IS_ANDROID) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => subscription.remove();
  }, [active, focused, onClose]);

  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <SearchTransition
        active={active}
        focused={focused}
        closeOnBlur={closeOnBlur}
        onActivate={onActivate}
        onRefocus={onRefocus ?? (() => fieldRef.current?.focus())}
        onCancel={onClose}
        activeContent={null}
        activeChrome={
          active ? (
            <SearchSurface
              inputRef={fieldRef}
              query={query}
              onChangeText={onChangeText}
              placeholder={placeholder}
              onSubmitEditing={onSubmitEditing}
              onClose={onClose}
              renderResults={renderResults}
              bottomInset={resultsBottomInset}
            />
          ) : null
        }
      >
        {children}
      </SearchTransition>
    </View>
  );
}

function DesktopSearchSurface({ bottomInset, renderResults, ...field }: SearchSurfaceProps) {
  const { top, bottom } = useSafeAreaInsets();
  const height = top + headerHeight;
  return (
    <AppScreen
      edges={[]}
      statusBarActive={false}
      transparent
      floatingHeader={
        <View testID="page-search-dock" style={[styles.topDock, { height, paddingTop: top }]}>
          <ChromeBackdrop scrollbarOcclusion="top" floatingFadeHeight={height} />
          <View style={styles.row}>
            <SearchDockRow {...field} />
          </View>
        </View>
      }
    >
      {renderResults(<View style={{ height: bottomInset ?? bottom }} />, height + spacing.sm)}
    </AppScreen>
  );
}

function KeyboardSearchSurface({
  bottomInset,
  renderResults,
  inputRef,
  query,
  onChangeText,
  placeholder,
  onSubmitEditing,
  onClose,
}: SearchSurfaceProps) {
  const { top, bottom } = useSafeAreaInsets();
  const safeBottom = bottomInset ?? bottom;
  const gutter = usePageGutter(SEARCH_BAR_SCREEN_GUTTER);
  // A focus transfer can leave an already-open keyboard in place without
  // delivering another movement event to this newly mounted surface.
  const [initialKeyboardHeight] = useState(() =>
    KeyboardController.isVisible() ? KeyboardController.state().height : 0,
  );
  const keyboardHeight = useSharedValue(initialKeyboardHeight);
  const settledKeyboardHeight = useSharedValue(initialKeyboardHeight);

  useKeyboardHandler(
    {
      onMove: (event) => {
        'worklet';
        keyboardHeight.set(event.height);
      },
      onInteractive: (event) => {
        'worklet';
        keyboardHeight.set(event.height);
      },
      onEnd: (event) => {
        'worklet';
        keyboardHeight.set(event.height);
        settledKeyboardHeight.set(event.height);
      },
    },
    [],
  );

  const rowMotion = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(safeBottom, keyboardHeight.get()) }],
  }));
  // Keep results behind the glass, with enough room to scroll the last item
  // clear of the dock once the keyboard settles.
  const resultClearance = useAnimatedStyle(() => ({
    height:
      Math.max(safeBottom, settledKeyboardHeight.get()) +
      uiDensity.searchBarHeight +
      spacing.sm * 2,
  }));

  return (
    // Share a single safe-area container with the results. A second inset
    // on a keyboard-tracking view can reserve the other pane's rail.
    <AppScreen edges={[]} statusBarActive={false} transparent>
      <View style={{ flex: 1, paddingTop: top }}>
        {renderResults(<Animated.View style={resultClearance} />, spacing.sm)}
      </View>
      <Animated.View testID="page-search-dock" style={[styles.dock, rowMotion]}>
        <View style={{ paddingHorizontal: gutter }}>
          <SearchDockRow
            inputRef={inputRef}
            query={query}
            onChangeText={onChangeText}
            placeholder={placeholder}
            onSubmitEditing={onSubmitEditing}
            onClose={onClose}
          />
        </View>
      </Animated.View>
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  dock: { position: 'absolute', start: 0, end: 0, bottom: spacing.sm, pointerEvents: 'box-none' },
  topDock: {
    position: 'absolute',
    start: 0,
    end: 0,
    top: 0,
    zIndex: 1,
    justifyContent: 'center',
    pointerEvents: 'box-none',
  },
  row: { paddingHorizontal: SEARCH_BAR_SCREEN_GUTTER },
});

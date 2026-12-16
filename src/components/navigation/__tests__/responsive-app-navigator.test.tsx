import { ExpoRoot, router, Stack, useFocusEffect, usePathname } from 'expo-router';
import { getMockContext } from 'expo-router/build/testing-library/mock-config';
import { useEffect, useState } from 'react';
import { Dimensions, Platform, Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TabSearchProvider, useTabSearchField } from '@/components/search/tab-search-state';

import { SearchTransition } from '@/components/search/SearchTransition';
import { usePrimaryPaneFocused } from '@/hooks/use-primary-pane-focused';
import { PrimaryPaneNavigationProvider } from '../primary-pane-navigation';
import { DisplayDivision } from '@/platform/display-division';
import { PrimaryPane } from '../PrimaryPane';
import { ResponsiveAppNavigator } from '../ResponsiveAppNavigator';

let mockRail: string | null = null;
jest.mock('@/platform/display-division', () => ({ DisplayDivision: () => null }));
jest.mock('react-native-reanimated', () => ({ useReducedMotion: () => false }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('expo-status-bar', () => ({ useVerticalBarEdgeIOS: () => mockRail }));
jest.mock('../incoming-message-banner-host', () => ({ IncomingMessageBannerHost: () => null }));
jest.mock('../PrimaryPane', () => ({
  PrimaryPane: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/search/search-shortcut', () => ({
  SearchShortcutPaneContext: jest.requireActual('react').createContext('single'),
}));
jest.mock('@/i18n/direction', () => ({ useIsRTL: () => mockRail === 'leading' }));
jest.mock('@/theme', () => ({
  useThemeColors: () => ({ background: '#fff' }),
  spacing: { lg: 16 },
}));
jest.mock('@/components/common/AppText', () => ({ AppText: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 32, right: 84 }),
}));

it('retains the detail route and back stack when folding and reopening with a system rail', async () => {
  let pathname = '';
  const original = Dimensions.get('window');
  const RootLayout = () => {
    const path = usePathname();
    useEffect(() => {
      pathname = path;
    }, [path]);
    return <Stack />;
  };
  // Mirror a search field and an embedded app that stops on focus cleanup.
  const stop = jest.fn();
  const start = () => stop;
  function Detail() {
    const [query, setQuery] = useState('');
    useFocusEffect(start);
    return <TextInput value={query} onChangeText={setQuery} />;
  }
  const context = getMockContext({
    _layout: RootLayout,
    '(app)/_layout': {
      default: () => <ResponsiveAppNavigator backgroundColor="#fff" />,
      unstable_settings: { anchor: '(tabs)' },
    },
    '(app)/(tabs)/_layout': () => <Stack />,
    '(app)/(tabs)/index': () => <Text>Inbox</Text>,
    '(app)/appearance': Detail,
  });
  const resize = (width: number, height: number, rail: string | null) =>
    act(async () => {
      mockRail = rail;
      Dimensions.set({ window: { ...original, width, height } });
    });
  let root: ReactTestRenderer | undefined;
  try {
    await resize(951, 669, 'trailing');
    await act(async () => {
      root = create(<ExpoRoot context={context} location="/" />);
    });
    await act(async () => router.push('/appearance'));
    const input = () => root!.root.findByType(TextInput);
    await act(async () => input().props.onChangeText('coffee'));
    const pane = () => root!.root.findByType(PrimaryPane).props;
    expect(pane()).toMatchObject({ windowWidth: 867, tabHostWidth: 951 });
    const divide = (center: number) =>
      act(async () => {
        root!.root
          .findByType(DisplayDivision!)
          .props.onDivisionChange({ nativeEvent: { center, width: 40 } });
      });
    await divide(475.5);
    expect(pane().fixedWidth).toBe(475.5);
    await divide(0);
    expect(pane().fixedWidth).toBeUndefined();
    await divide(475.5);
    await resize(466, 678, 'trailing');
    expect(root!.root.findAllByType(PrimaryPane)).toHaveLength(0);
    expect(pathname).toBe('/appearance');
    expect(input().props.value).toBe('coffee');
    expect(stop).not.toHaveBeenCalled();
    await resize(669, 951, null);
    if (Platform.OS === 'ios' && !Platform.isPad) {
      expect(root!.root.findAllByType(PrimaryPane)).toHaveLength(0);
    } else {
      expect(pane().tabHostWidth).toBeUndefined();
    }
    expect(input().props.value).toBe('coffee');
    await resize(951, 669, 'leading');
    expect(pane()).toMatchObject({ windowWidth: 919, tabHostWidth: 951 });
    expect(pane().fixedWidth).toBeUndefined();
    await divide(470);
    expect(pane().fixedWidth).toBe(481);
    expect(pathname).toBe('/appearance');
    expect(input().props.value).toBe('coffee');
    expect(stop).not.toHaveBeenCalled();
    await act(async () => router.back());
    expect(stop).toHaveBeenCalledTimes(1);
    expect(pathname).toBe('/');
  } finally {
    await act(async () => root?.unmount());
    mockRail = null;
    Dimensions.set({ window: original });
  }
});

it('keeps primary search through both folds and discards it on account changes', async () => {
  const original = Dimensions.get('window');
  const dismiss = jest.fn();
  function Contacts() {
    const [active, setActive] = useTabSearchField('contactsActive', false);
    const [query, setQuery] = useTabSearchField('contactsQuery', '');
    const focused = usePrimaryPaneFocused();
    const activate = () => setActive(true);
    return (
      <SearchTransition
        active={active}
        focused={focused}
        activeContent={<TextInput value={query} onChangeText={setQuery} />}
        onActivate={activate}
        onCancel={() => {
          dismiss();
          setActive(false);
          setQuery('');
        }}
      >
        <Text onPress={activate}>Search</Text>
      </SearchTransition>
    );
  }
  const context = getMockContext({
    _layout: () => <Stack />,
    '(app)/_layout': () => <ResponsiveAppNavigator backgroundColor="#fff" />,
    '(app)/(tabs)/_layout': () => (
      <PrimaryPaneNavigationProvider>
        <Stack />
      </PrimaryPaneNavigationProvider>
    ),
    '(app)/chat': () => null,
    '(app)/(tabs)/index': () => null,
    '(app)/(tabs)/contacts': Contacts,
  });
  const render = (account: string) => (
    <TabSearchProvider account={account}>
      <ExpoRoot context={context} location="/contacts" />
    </TabSearchProvider>
  );
  const resize = (width: number, height: number) =>
    act(async () => Dimensions.set({ window: { ...original, width, height } }));
  let root!: ReactTestRenderer;
  const warn = jest.spyOn(console, 'warn');
  try {
    await resize(466, 678);
    await act(async () => {
      root = create(render('first'));
    });
    const start = () => act(async () => root.root.findByType(Text).props.onPress());
    const input = () => root.root.findByType(TextInput);
    await start();
    await act(async () => input().props.onChangeText('maya'));
    await resize(951, 669);
    expect(input().props.value).toBe('maya');
    await act(async () => router.push('/chat'));
    for (const [width, height] of [
      [466, 678],
      [669, 951],
    ]) {
      await resize(width, height);
      await resize(951, 669);
      expect(dismiss).not.toHaveBeenCalled();
      expect(input().props.value).toBe('maya');
    }
    await act(async () => router.back());
    await act(async () => input().props.onChangeText('ben'));
    await resize(466, 678);
    expect(input().props.value).toBe('ben');
    await act(async () => root.update(render('second')));
    expect(root.root.findAllByType(TextInput)).toHaveLength(0);
    await start();
    expect(input().props.value).toBe('');
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('navigation.getState() was called during render'),
    );
  } finally {
    warn.mockRestore();
    await act(async () => root?.unmount());
    Dimensions.set({ window: original });
  }
});

import { ListRow } from '@/components/common/ListRow';
import { readSearchHistory } from '@/services/explore/search-history';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ActivityIndicator } from 'react-native';
import { naddrEncode } from 'nostr-tools/nip19';
import ExploreScreen from '../../../app/(app)/(tabs)/explore';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type { ExploreEntry } from '@/services/explore/model';
import { TabSearchProvider } from '@/components/search/tab-search-state';
import { SearchTransition } from '@/components/search/SearchTransition';
import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import { SearchBar } from '@/components/search/SearchBar';
import { QrScanButton } from '@/components/common/QrScanButton';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { HeaderActionGroup } from '@/components/common/HeaderActionGroup';
import { ApplicationGrid } from '../ApplicationGrid';
import { AppText } from '@/components/common/AppText';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { ExploreDiscovery } from '../ExploreDiscovery';
import { useExploreSearchHandoffStore } from '@/stores/explore-search-handoff.store';
import { useToastStore } from '@/stores/toast.store';
import { resolveApplicationAddress } from '@/services/explore/address-search';
import { exploreService } from '@/services/explore/service';
import { discoveryStore } from '@/services/explore/discovery';

jest.mock('@/components/common/ListRow', () => ({ ListRow: 'ListRow' }));
jest.mock('@/db/client', () => ({ db: {} }));
jest.mock('@/services/explore/search-history', () => ({
  ...jest.requireActual('@/services/explore/search-history'),
  readSearchHistory: jest.fn(async () => []),
}));

const mockNavigate = jest.fn();
const mockTabsNavigation = {
  addListener: jest.fn(() => () => {}),
  getState: () => ({ index: 0, routes: [{ name: 'explore', key: 'explore' }] }),
};
let mockHandoff: string | undefined;
let mockFocused = true;
let mockExplore: { account: string | null; loaded: boolean; entries: ExploreEntry[] } = {
  account: 'account',
  loaded: true,
  entries: [],
};
jest.mock('expo-router/react-navigation', () => ({
  useNavigationState: (
    select: (state: ReturnType<typeof mockTabsNavigation.getState>) => boolean,
  ) => select(mockTabsNavigation.getState()),
}));
jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockNavigate(href) },
  useLocalSearchParams: () => ({ searchHandoff: mockHandoff }),
  useIsFocused: () => mockFocused,
  useNavigation: () => mockTabsNavigation,
  useRoute: () => ({ key: 'explore' }),
}));
jest.mock('@/platform', () => ({ platform: { napplet: {} } }));
jest.mock('@/services/explore/windows', () => ({
  tryOpenApplicationWindow: jest.fn(async () => false),
}));
jest.mock('@/services/applications/network', () => ({ ApplicationNetwork: jest.fn() }));
jest.mock('@/services/explore/repository', () => ({ readEntries: jest.fn() }));
jest.mock('@/services/explore/service', () => ({
  exploreService: {
    activate: jest.fn(async () => {}),
    loadFavoriteSearchMetadata: jest.fn(async () => {}),
    loadMoreFavorites: jest.fn(async () => {}),
    prepare: jest.fn(() => 7),
    resolveFavorite: jest.fn(async (app) => app),
  },
}));
jest.mock('@/services/explore/address-search', () => ({
  ...jest.requireActual('@/services/explore/address-query'),
  resolveApplicationAddress: jest.fn(),
}));
jest.mock('@/services/napplet/service', () => ({ nappletService: { prepareOpen: jest.fn() } }));
jest.mock('@/hooks/use-explore-share', () => ({ useExploreShare: () => jest.fn() }));
jest.mock('@/stores/explore.store', () => ({ useExplore: () => mockExplore }));
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: (select: (state: { activePubkey: string }) => unknown) =>
    select({ activePubkey: 'account' }),
}));
jest.mock('@/components/navigation/primary-pane-navigation', () => ({
  usePrimaryPaneNavigation: () => ({ open: mockNavigate }),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: jest.requireActual('react-native').View,
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, start: 0, end: 0 }),
}));
jest.mock('react-i18next', () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: object) => unknown) => select({ accent: 'blue' }),
}));
jest.mock('@/components/common/AppScreen', () => ({
  useAppScreenHorizontalEdges: () => ['left', 'right'],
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
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: ({
    left,
    right,
    below,
    renderTitleControl,
  }: {
    left?: React.ReactNode;
    right?: React.ReactNode;
    below?: React.ReactNode;
    renderTitleControl?: (width: number) => React.ReactNode;
  }) => (
    <>
      {left}
      {right}
      {renderTitleControl?.(104)}
      {below}
    </>
  ),
  useScreenHeaderClearance: (below = 0) => 76 + below,
}));
jest.mock('@/components/search/SearchTransition', () => ({
  SearchTransition: ({
    active,
    contentActive = active,
    activeChrome,
    persistentChrome,
    activeContent,
    children,
  }: {
    active: boolean;
    contentActive: boolean;
    activeChrome: React.ReactNode;
    persistentChrome: React.ReactNode;
    activeContent: React.ReactNode;
    children: React.ReactNode;
  }) => (
    <>
      {active ? activeChrome : null}
      {contentActive ? activeContent : children}
      {persistentChrome}
    </>
  ),
}));
jest.mock('react-native-keyboard-controller', () => ({
  KeyboardController: { isVisible: () => false },
  useKeyboardHandler: jest.fn(),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: jest.requireActual<typeof import('react-native')>('react-native').View },
  useAnimatedStyle: (style: () => object) => style(),
  withTiming: (value: number) => value,
  useSharedValue: (value: number | boolean) => ({ get: () => value, set: jest.fn() }),
}));
jest.mock('@/components/common/HeaderBackButton', () => ({ HeaderBackButton: 'BackButton' }));
jest.mock('lucide-react-native/icons/search', () => () => null, { virtual: true });
jest.mock('lucide-react-native/icons/x', () => () => null, { virtual: true });
jest.mock('@/components/search/SearchBar', () => ({
  SearchBar: 'SearchBar',
  SEARCH_BAR_SCREEN_GUTTER: 12,
}));
jest.mock('@/components/common/IconButton', () => ({ IconButton: 'IconButton' }));
jest.mock('@/components/common/FloatingIconButton', () => ({
  FloatingIconButton: 'FloatingIconButton',
}));
jest.mock('lucide-react-native/icons/arrow-up-left', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('lucide-react-native/icons/rotate-ccw-clock', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('@/components/common/AppText', () => ({ AppText: 'Text' }));
jest.mock('@/components/common/QrScanButton', () => ({ QrScanButton: 'ScanButton' }));
jest.mock('@/components/napplet/ExploreDiscovery', () => ({
  ExploreDiscovery: ({
    header,
    suggestions,
  }: {
    header?: React.ReactNode;
    suggestions?: React.ReactNode;
  }) => (
    <>
      {header}
      {suggestions}
    </>
  ),
}));
jest.mock('@/components/napplet/ApplicationGrid', () => ({
  ApplicationGrid: ({ header }: { header?: React.ReactNode }) => <>{header}</>,
}));
jest.mock(
  '@solar-icons/react-native/category/settings/Linear/Settings',
  () => ({ Settings: () => null }),
  { virtual: true },
);
jest.mock('@/components/common/SegmentedControl', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock(
  '@solar-icons/react-native/category/settings/Linear/Widget',
  () => ({ Widget: () => null }),
  { virtual: true },
);

let renderer: ReactTestRenderer;
beforeEach(async () => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.mocked(readSearchHistory).mockResolvedValue([]);
  discoveryStore.setState({ addressCache: { account: null, entries: [] } });
  mockHandoff = undefined;
  mockFocused = true;
  mockExplore = { account: 'account', loaded: true, entries: [] };
  useExploreSearchHandoffStore.setState({ pending: null });
  await act(async () => {
    renderer = create(<ExploreScreen />);
  });
});
afterEach(() => {
  act(() => renderer?.unmount());
  jest.useRealTimers();
});

async function selectDiscover() {
  await act(async () => renderer.root.findByType(SegmentedControl).props.onChange('discover'));
}

it('does not flash a spinner or empty state for a quick local Favorites read', async () => {
  mockExplore = { account: 'account', loaded: false, entries: [] };
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(30);
  });
  expect(renderer.root.findAllByType(ActivityIndicator)).toHaveLength(0);
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'applications.empty_title'),
  ).toBe(false);
  mockExplore = {
    account: 'account',
    loaded: true,
    entries: [{ key: 'saved', desktopPosition: 0 } as ExploreEntry],
  };
  await act(async () => {
    renderer.update(<ExploreScreen />);
    await jest.advanceTimersByTimeAsync(150);
  });
  expect(renderer.root.findAllByType(ActivityIndicator)).toHaveLength(0);
  expect(renderer.root.findAllByType(ApplicationGrid)).toHaveLength(1);
});

it('shows loading feedback when the local Favorites read remains pending', async () => {
  mockExplore = { account: 'account', loaded: false, entries: [] };
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(150);
  });
  expect(renderer.root.findAllByType(ActivityIndicator)).toHaveLength(1);
});

it('shows the grid when the local Favorites snapshot is ready', async () => {
  mockExplore = {
    account: 'account',
    loaded: true,
    entries: [
      { key: 'favorite', title: 'Saved app', desktopPosition: 0, lastUsedAt: null } as ExploreEntry,
    ],
  };
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findByType(ApplicationGrid).props.items).toEqual(mockExplore.entries);
});

it('switches Apps sections in the same header without navigating', async () => {
  const header = renderer.root.findByType(ScreenHeader);
  expect(header.props).toMatchObject({ tabRoot: true });
  expect(header.props.title).toBeUndefined();
  expect(header.props.left).toBeUndefined();
  const group = header.findByType(HeaderActionGroup);
  expect(group.findByType(QrScanButton).props.variant).toBe('plain');
  expect(group.findByType(HeaderSearchButton).props).toMatchObject({
    label: 'applications.search_placeholder',
    variant: 'plain',
  });
  expect(
    group.findAllByType(FloatingIconButton).map((button) => button.props.accessibilityLabel),
  ).toEqual(['applications.search_placeholder']);
  const settings = header
    .findAllByType(FloatingIconButton)
    .find((button) => button.props.accessibilityLabel === 'settings.title');
  expect(settings).toBeDefined();
  expect(settings?.props.variant).toBeUndefined();
  const segments = header.findByType(SegmentedControl);
  expect(segments.props).toMatchObject({
    compact: true,
    availableWidth: 104,
    value: 'my-apps',
    options: [
      { value: 'my-apps', label: 'applications.my_apps' },
      { value: 'discover', label: 'applications.discover' },
    ],
  });
  expect(renderer.root.findAllByType(ExploreDiscovery)).toHaveLength(0);

  await selectDiscover();
  expect(segments.props.value).toBe('discover');
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(renderer.root.findByType(ExploreDiscovery).props.headerHeight).toBe(76);
  expect(renderer.root.findByType(ExploreDiscovery).props.scope).toBe('discover');
});

it.each(['my-apps', 'discover'])(
  'opens an empty docked search and exits from the close button',
  async (scope) => {
    if (scope === 'discover') await selectDiscover();
    expect(
      renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress),
    ).toHaveLength(0);
    await act(async () => {
      renderer.root.findByType(HeaderSearchButton).props.onPress();
    });
    expect(renderer.root.findByType(SearchTransition).props.active).toBe(true);
    expect(renderer.root.findByType(SearchBar).props.value).toBe('');
    const close = renderer.root
      .findAllByType(FloatingIconButton)
      .find((button) => button.props.accessibilityLabel === 'search.cancel')!;
    await act(async () => {
      close.props.onPress();
    });
    expect(
      renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress),
    ).toHaveLength(0);
  },
);

it('refocuses the mounted Discover input without clearing the query', async () => {
  const focus = jest.fn();
  await act(async () => {
    renderer.unmount();
    renderer = create(<ExploreScreen />, {
      createNodeMock: (node) => (node.type === SearchBar ? { focus } : null),
    });
  });
  await selectDiscover();
  await act(async () => {
    renderer.root.findByType(SearchTransition).props.onActivate();
  });
  // Android focuses the newly mounted input on the next frame.
  act(() => {
    jest.advanceTimersByTime(16);
  });
  expect(focus).toHaveBeenCalledTimes(1);
  const input = () => renderer.root.findByType(SearchBar);
  await act(async () => {
    input().props.onChangeText('notes');
  });
  await act(async () => {
    renderer.root.findByType(SearchTransition).props.onRefocus();
  });
  expect(focus).toHaveBeenCalledTimes(2);
  expect(input().props.value).toBe('notes');
});

it.each(['https://example.com/app', 'http://example.com/app'])(
  'opens scanned %s directly in the website runtime',
  async (value) => {
    await act(async () => {
      renderer.root.findByType(QrScanButton).props.onScanned(`  ${value}  `);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(renderer.root.findByType(ScreenHeader).props.tabRoot).toBe(true);
    expect(
      renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress),
    ).toHaveLength(0);
    expect(exploreService.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'website', address: value }),
      'account',
    );
    expect(mockNavigate).toHaveBeenCalledWith('/explore-run?runId=7');
    expect(resolveApplicationAddress).not.toHaveBeenCalled();
  },
);

it.each([35129, 35130, 35128])(
  'opens scanned kind-%s naddr details after verified resolution',
  async (kind) => {
    const value = naddrEncode({ kind, pubkey: 'a'.repeat(64), identifier: 'app' });
    const app = { key: value, title: 'App' } as ExploreEntry;
    jest.mocked(resolveApplicationAddress).mockResolvedValueOnce(app);
    await act(async () => {
      renderer.root.findByType(QrScanButton).props.onScanned(`nostr:${value}`);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(mockNavigate).toHaveBeenCalledWith(`/explore-details?key=${value}&catalog=1`);
    expect(discoveryStore.getState().addressCache.entries).toEqual([app]);
    expect(exploreService.prepare).not.toHaveBeenCalled();
    expect(
      renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress),
    ).toHaveLength(0);
  },
);

it.each(['my-apps', 'discover'])(
  'cancels a pending naddr lookup when docked search closes',
  async (scope) => {
    let finish!: (app: ExploreEntry) => void;
    jest.mocked(resolveApplicationAddress).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const value = naddrEncode({ kind: 35130, pubkey: 'a'.repeat(64), identifier: 'cancelled' });
    if (scope === 'discover') await selectDiscover();
    await act(async () => {
      renderer.root.findByType(HeaderSearchButton).props.onPress();
    });
    await act(async () => {
      renderer.root.findByType(SearchBar).props.onChangeText(value);
    });
    await act(async () => {
      renderer.root.findByType(SearchBar).props.onSubmitEditing();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    const signal = jest.mocked(resolveApplicationAddress).mock.calls[0][3];
    const close = renderer.root
      .findAllByType(FloatingIconButton)
      .find((button) => button.props.accessibilityLabel === 'search.cancel')!;

    await act(async () => {
      close.props.onPress();
    });
    await act(async () => {
      finish({ key: value } as ExploreEntry);
    });

    expect(
      renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress),
    ).toHaveLength(0);
    expect(signal.aborted).toBe(true);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(discoveryStore.getState().addressCache.entries).toEqual([]);
  },
);

it('ignores a late naddr result after a replacement scan', async () => {
  let finish!: (app: ExploreEntry) => void;
  jest.mocked(resolveApplicationAddress).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const value = naddrEncode({ kind: 35130, pubkey: 'a'.repeat(64), identifier: 'old' });
  await act(async () => {
    renderer.root.findByType(QrScanButton).props.onScanned(value);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  const signal = jest.mocked(resolveApplicationAddress).mock.calls[0][3];
  await act(async () => {
    renderer.root.findByType(QrScanButton).props.onScanned('https://example.com/new');
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  await act(async () => {
    finish({ key: value } as ExploreEntry);
  });
  expect(signal.aborted).toBe(true);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledWith('/explore-run?runId=7');
  expect(discoveryStore.getState().addressCache.entries).toEqual([]);
});

it('reports a failed naddr lookup without launching or recording an application', async () => {
  const value = naddrEncode({ kind: 35130, pubkey: 'a'.repeat(64), identifier: 'missing' });
  jest.mocked(resolveApplicationAddress).mockRejectedValueOnce(new Error('applications.not_found'));
  await act(async () => {
    renderer.root.findByType(QrScanButton).props.onScanned(value);
  });
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(mockNavigate).not.toHaveBeenCalled();
  expect(discoveryStore.getState().addressCache.entries).toEqual([]);
  expect(useToastStore.getState()).toMatchObject({
    message: 'applications.not_found',
    variant: 'error',
    target: 'primary',
  });
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'applications.not_found'),
  ).toBe(false);
});

it('keeps invalid scans out of discovery search', async () => {
  await act(async () => {
    renderer.root.findByType(QrScanButton).props.onScanned('not-an-app-address');
  });
  expect(renderer.root.findByType(ScreenHeader).props.tabRoot).toBe(true);
  expect(renderer.root.findAllByType(ExploreDiscovery)).toHaveLength(0);
  expect(useToastStore.getState()).toMatchObject({
    message: 'applications.invalid_manifest',
    variant: 'error',
    target: 'primary',
  });
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'applications.invalid_manifest'),
  ).toBe(false);
});

it('opens a home-scanned website directly without changing scope', async () => {
  const value = 'https://example.com/from-home';
  let id!: number;
  act(() => {
    id = useExploreSearchHandoffStore.getState().start({ account: 'account', value });
  });
  mockHandoff = String(id);
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findByType(ScreenHeader).props.tabRoot).toBe(true);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(0);
  });
  expect(mockNavigate).toHaveBeenCalledWith('/explore-run?runId=7');
  expect(renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress)).toHaveLength(
    0,
  );
  expect(useExploreSearchHandoffStore.getState().pending).toBeNull();
});

it("does not consume another account's scan", async () => {
  let id!: number;
  act(() => {
    id = useExploreSearchHandoffStore
      .getState()
      .start({ account: 'other', value: 'https://example.com/private' });
  });
  mockHandoff = String(id);
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findByType(ScreenHeader).props.tabRoot).toBe(true);
  expect(renderer.root.findAllByType(ExploreDiscovery)).toHaveLength(0);
});

it('keeps saved-app and catalogue searches independent', async () => {
  const favorite = {
    key: 'favorite',
    title: 'Saved app',
    desktopPosition: 0,
    lastUsedAt: null,
  } as ExploreEntry;
  const recent = {
    key: 'recent',
    title: 'Recent app',
    desktopPosition: null,
    lastUsedAt: 10,
  } as ExploreEntry;
  mockExplore.entries = [favorite, recent];
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  await act(async () => {
    renderer.root.findByType(HeaderSearchButton).props.onPress();
  });
  await act(async () => {
    renderer.root.findByType(SearchBar).props.onChangeText('app');
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.scope).toBe('my-apps');
  expect(renderer.root.findByType(ExploreDiscovery).props.favorites).toEqual([favorite]);
  const close = renderer.root
    .findAllByType(FloatingIconButton)
    .find((button) => button.props.accessibilityLabel === 'search.cancel')!;
  await act(async () => close.props.onPress());
  await selectDiscover();
  expect(renderer.root.findAllByType(SearchBar).filter((node) => !node.props.onPress)).toHaveLength(
    0,
  );
  await act(async () => {
    renderer.root.findByType(HeaderSearchButton).props.onPress();
  });
  expect(renderer.root.findByType(SearchBar).props.value).toBe('');
  await act(async () => {
    renderer.root.findByType(SearchBar).props.onChangeText('catalogue');
  });
  expect(renderer.root.findByType(ExploreDiscovery).props).toMatchObject({
    query: 'catalogue',
    scope: 'discover',
  });
});

it('keeps settings accessible in both modes and recent apps out of the Favorites grid', async () => {
  const favorite = { key: 'favorite', desktopPosition: 0, lastUsedAt: null } as ExploreEntry;
  const recent = { key: 'recent', desktopPosition: null, lastUsedAt: 10 } as ExploreEntry;
  mockExplore.entries = [favorite, recent];
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findByType(ApplicationGrid).props.items).toEqual([favorite]);
  expect(renderer.root.findByType(ApplicationGrid).props.recent).toBeUndefined();
  const settings = renderer.root
    .findAllByType(FloatingIconButton)
    .find((button) => button.props.accessibilityLabel === 'settings.title');
  expect(settings).toBeDefined();
  await act(async () => {
    settings!.props.onPress();
  });
  expect(mockNavigate).toHaveBeenCalledWith('/explore-settings');
  await selectDiscover();
  const discoveryHeader = renderer.root.findByType(ScreenHeader);
  expect(discoveryHeader.props.tabRoot).toBe(true);
  expect(discoveryHeader.findAllByType(QrScanButton)).toHaveLength(1);
  const discoverSettings = discoveryHeader
    .findAllByType(FloatingIconButton)
    .find((button) => button.props.accessibilityLabel === 'settings.title')!;
  await act(async () => {
    discoverSettings.props.onPress();
  });
  expect(mockNavigate).toHaveBeenLastCalledWith('/explore-settings');
});

it('shows empty Favorites for accounts with only recent apps while keeping settings accessible', async () => {
  mockExplore.entries = [{ key: 'recent', desktopPosition: null, lastUsedAt: 10 } as ExploreEntry];
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findAllByType(ApplicationGrid)).toHaveLength(0);
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'applications.empty_title'),
  ).toBe(true);
  expect(
    renderer.root
      .findAllByType(FloatingIconButton)
      .map((button) => button.props.accessibilityLabel),
  ).toEqual(['applications.search_placeholder', 'settings.title']);
});

it('queries Favorites once on entry without repeating the query for store updates', async () => {
  expect(exploreService.activate).toHaveBeenCalledWith('account', { refresh: true });
  mockExplore = { account: 'account', loaded: true, entries: [] };
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(exploreService.activate).toHaveBeenCalledTimes(1);
});

it('queries Favorites again each time focus returns and does no query while blurred', async () => {
  jest.mocked(exploreService.activate).mockClear();
  mockFocused = false;
  mockExplore = { account: null, loaded: false, entries: [] };
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(exploreService.activate).not.toHaveBeenCalled();
  mockFocused = true;
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(exploreService.activate).toHaveBeenCalledTimes(1);
  mockExplore = { account: 'account', loaded: true, entries: [] };
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  mockFocused = false;
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  mockFocused = true;
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(exploreService.activate).toHaveBeenCalledTimes(2);
});

it('shows launch failures in an error toast while preserving the Favorites grid', async () => {
  mockExplore.entries = [{ key: 'saved', desktopPosition: 0, lastUsedAt: null } as ExploreEntry];
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  jest.mocked(exploreService.prepare).mockImplementationOnce(() => {
    throw new Error('failed');
  });
  await act(async () => {
    await renderer.root.findByType(ApplicationGrid).props.onOpen(mockExplore.entries[0]);
  });
  expect(useToastStore.getState()).toMatchObject({
    message: 'applications.request_failed',
    variant: 'error',
    target: 'primary',
  });
  expect(
    renderer.root
      .findAllByType(AppText)
      .some((node) => node.props.children === 'applications.request_failed'),
  ).toBe(false);
  expect(renderer.root.findByType(ApplicationGrid).props.items).toEqual(mockExplore.entries);
});

it('opens action discovery and keeps its filter after consuming the handoff', async () => {
  const action = { name: 'view:1', auxiliary: true };
  await act(async () => {
    const id = useExploreSearchHandoffStore
      .getState()
      .start({ account: 'account', value: '', action });
    mockHandoff = String(id);
    renderer.update(<ExploreScreen />);
  });
  expect(useExploreSearchHandoffStore.getState().pending).toBeNull();
  expect(renderer.root.findByType(SegmentedControl).props.value).toBe('discover');
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(action);
  const app = { key: 'result', kind: 'napp' } as ExploreEntry;
  await act(async () => {
    renderer.root.findByType(ExploreDiscovery).props.onDetails(app);
  });
  expect(mockNavigate).toHaveBeenLastCalledWith(
    '/explore-details?key=result&catalog=1&discovery=napps',
  );
  await act(async () => {
    renderer.root.findByType(ExploreDiscovery).props.onPermissions(app);
  });
  expect(mockNavigate).toHaveBeenLastCalledWith(
    '/explore-details?key=result&permissions=1&discovery=napps',
  );
  await act(async () => {
    renderer.root.findByType(ExploreDiscovery).props.onClearAction();
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toBeUndefined();
});

it('applies new action handoffs while Discover is already selected without a route-param change', async () => {
  await selectDiscover();
  const first = { name: 'relay', auxiliary: false };
  await act(async () => {
    useExploreSearchHandoffStore.getState().start({ account: 'account', value: '', action: first });
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(first);
  expect(useExploreSearchHandoffStore.getState().pending).toBeNull();
  const second = { name: 'edit', auxiliary: true };
  await act(async () => {
    useExploreSearchHandoffStore
      .getState()
      .start({ account: 'account', value: '', action: second });
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(second);
  expect(useExploreSearchHandoffStore.getState().pending).toBeNull();
});

it('keeps an applied or cleared filter when navigation params arrive after the handoff is consumed', async () => {
  await selectDiscover();
  let id = 0;
  const action = { name: 'relay', auxiliary: false };
  await act(async () => {
    id = useExploreSearchHandoffStore.getState().start({ account: 'account', value: '', action });
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(action);
  expect(useExploreSearchHandoffStore.getState().pending).toBeNull();
  await act(async () => {
    mockHandoff = String(id);
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(action);
  await act(async () => {
    renderer.root.findByType(ExploreDiscovery).props.onClearAction();
  });
  await act(async () => {
    mockHandoff = String(id + 1);
    renderer.update(<ExploreScreen />);
  });
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toBeUndefined();
});

it('waits for focus before accepting a handoff when the hidden Apps route has no matching route params', async () => {
  mockFocused = false;
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  const action = { name: 'relay', auxiliary: false };
  await act(async () => {
    useExploreSearchHandoffStore.getState().start({ account: 'account', value: '', action });
  });
  expect(useExploreSearchHandoffStore.getState().pending?.action).toEqual(action);
  expect(renderer.root.findByType(SegmentedControl).props.value).toBe('my-apps');
  mockFocused = true;
  await act(async () => {
    renderer.update(<ExploreScreen />);
  });
  expect(useExploreSearchHandoffStore.getState().pending).toBeNull();
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(action);
});

it('keeps a capability filter in Discover only when switching sections', async () => {
  const action = { name: 'view:1', auxiliary: true };
  await act(async () => {
    useExploreSearchHandoffStore.getState().start({ account: 'account', value: '', action });
  });
  await act(async () => renderer.root.findByType(SegmentedControl).props.onChange('my-apps'));
  await act(async () => renderer.root.findByType(HeaderSearchButton).props.onPress());
  await act(async () => renderer.root.findByType(SearchBar).props.onChangeText('saved'));
  expect(renderer.root.findByType(ExploreDiscovery).props).toMatchObject({
    scope: 'my-apps',
    actionFilter: undefined,
  });
  const close = renderer.root
    .findAllByType(FloatingIconButton)
    .find((button) => button.props.accessibilityLabel === 'search.cancel')!;
  await act(async () => close.props.onPress());
  await selectDiscover();
  expect(renderer.root.findByType(ExploreDiscovery).props.actionFilter).toEqual(action);
});

it('opens visited suggestions directly while the trailing action only fills the input', async () => {
  jest.mocked(readSearchHistory).mockResolvedValue([
    { address: 'https://example.com/notes', title: 'Article' },
    { address: 'https://other.com/', title: 'Other' },
  ]);
  await act(async () => {
    renderer.root.findByType(HeaderSearchButton).props.onPress();
  });
  const suggestions = () => renderer.root.findAllByType(ListRow);
  expect(suggestions()).toHaveLength(0);
  const input = () => renderer.root.findByType(SearchBar);
  await act(async () => {
    input().props.onChangeText('example');
  });
  expect(suggestions()).toHaveLength(1);
  expect(suggestions()[0].props).toMatchObject({
    title: 'Article',
    subtitle: 'https://example.com/notes',
  });
  const stopPropagation = jest.fn();
  await act(async () => {
    suggestions()[0].props.trailing.props.onPress({ stopPropagation });
  });
  expect(stopPropagation).toHaveBeenCalled();
  expect(input().props.value).toBe('https://example.com/notes');
  expect(suggestions()).toHaveLength(0);
  expect(exploreService.prepare).not.toHaveBeenCalled();
  await act(async () => {
    input().props.onChangeText('   ');
  });
  expect(renderer.root.findAllByType(ExploreDiscovery)).toHaveLength(0);
  await act(async () => {
    input().props.onChangeText('example');
  });
  await act(async () => {
    suggestions()[0].props.onPress();
  });
  expect(renderer.root.findByType(SearchTransition).props.active).toBe(false);
  await act(async () => {
    await jest.runOnlyPendingTimersAsync();
  });
  expect(exploreService.prepare).toHaveBeenCalledWith(
    expect.objectContaining({ key: 'https://example.com/notes', title: 'Article' }),
    'account',
  );
});

it('opens website search results directly without navigating through details', async () => {
  await act(async () => {
    renderer.root.findByType(HeaderSearchButton).props.onPress();
  });
  await act(async () => {
    renderer.root.findByType(SearchBar).props.onChangeText('example.com');
  });
  const website = {
    key: 'https://example.com/',
    address: 'https://example.com/',
    kind: 'website',
    desktopPosition: null,
  } as ExploreEntry;
  await act(async () => {
    await renderer.root.findByType(ExploreDiscovery).props.onOpenWebsite(website);
  });
  expect(exploreService.prepare).toHaveBeenCalledWith(website, 'account');
  expect(mockNavigate).toHaveBeenCalledWith('/explore-run?runId=7');
  expect(mockNavigate).not.toHaveBeenCalledWith(expect.stringContaining('explore-details'));
});

it('restores Discover results across tab remounts and prefers a new capability request', async () => {
  const remount = (key: string) =>
    act(async () =>
      renderer.update(
        <TabSearchProvider account="account">
          <ExploreScreen key={key} />
        </TabSearchProvider>,
      ),
    );
  await remount('wide');
  const action = { name: 'view:1', auxiliary: true };
  await act(async () => {
    useExploreSearchHandoffStore.getState().start({ account: 'account', value: '', action });
  });
  await act(async () => renderer.root.findByType(HeaderSearchButton).props.onPress());
  await act(async () => renderer.root.findByType(SearchBar).props.onChangeText('notes'));
  const results = () => renderer.root.findByType(ExploreDiscovery).props;
  await remount('compact');
  expect(results()).toMatchObject({ query: 'notes', scope: 'discover', actionFilter: action });
  const next = { name: 'edit', auxiliary: false };
  await act(async () => {
    useExploreSearchHandoffStore.getState().start({ account: 'account', value: '', action: next });
  });
  expect(results().actionFilter).toEqual(next);
  await act(async () => results().onClearAction());
  await remount('reopened');
  expect(results()).toMatchObject({ query: 'notes', scope: 'discover', actionFilter: undefined });
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ApplicationDetailsActions } from '../ApplicationDetailsActions';
import { HeaderActionMenuButton } from '@/components/common/HeaderActionMenuButton';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { router } from 'expo-router';
import type { ExploreEntry } from '@/services/explore/model';
const mockFavorite = jest.fn();
let mockAdded: boolean | undefined = false;
const mockState = { account: 'account', loaded: true, entries: [] as ExploreEntry[] };
jest.mock('@/stores/explore.store', () => ({ useExplore: () => mockState }));
jest.mock('@/hooks/use-application-favorite', () => ({
  useApplicationFavorite: () => mockFavorite,
}));
jest.mock('@/hooks/use-application-membership', () => ({
  useApplicationMembership: () => ({ added: mockAdded }),
}));
jest.mock('@/hooks/use-clipboard', () => ({
  useClipboard: () => ({ copyText: jest.fn(async () => true) }),
}));
jest.mock('@/stores/toast.store', () => ({ showToast: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: ({ right }: { right: React.ReactNode }) => right,
}));
jest.mock('@/components/common/HeaderActionMenuButton', () => ({
  HeaderActionMenuButton: 'HeaderActions',
}));
jest.mock('@/components/common/HeaderActionMenu', () => ({ HEADER_ACTION_MENU_ICON_SIZE: 20 }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: object) => unknown) => select({ accent: 'blue' }),
}));
jest.mock('lucide-react-native/icons/copy', () => () => null);
jest.mock('lucide-react-native/icons/plus', () => () => null);
jest.mock('lucide-react-native/icons/trash-2', () => () => null);
jest.mock(
  '@solar-icons/react-native/category/security/Linear/ShieldCheck',
  () => ({ ShieldCheck: () => null }),
  { virtual: true },
);
jest.mock('@solar-icons/react-native/category/ui/Linear/Share', () => ({ Share: () => null }), {
  virtual: true,
});
const app: ExploreEntry = {
  key: 'notes',
  address: 'https://example.com',
  title: 'Notes',
  kind: 'website',
  description: '',
  required: [],
  servers: [],
  desktopPosition: null,
  lastUsedAt: null,
};
let renderer: ReactTestRenderer;
const render = (entry = app, account = 'account') => (
  <ApplicationDetailsActions
    title={entry.title}
    entry={entry}
    account={account}
    onShare={() => {}}
  />
);
const items = () =>
  renderer.root.findByType(HeaderActionMenuButton).props.items as {
    key: string;
    title: string;
    tone?: string;
    onPress(): void;
  }[];
const membershipItem = () =>
  items().find(
    (item) => item.title === 'applications.add_app' || item.title === 'applications.remove_app',
  )!;
afterEach(() => {
  act(() => renderer?.unmount());
  jest.clearAllMocks();
});
it('shows Favorite and permissions without Remove for an unused app', async () => {
  mockAdded = false;
  mockState.entries = [];
  await act(async () => {
    renderer = create(render());
  });
  expect(items()).toHaveLength(4);
  expect(membershipItem()?.title).toBe('applications.add_app');
  act(() => {
    membershipItem().onPress();
  });
  expect(mockFavorite).toHaveBeenCalledWith(app, true);
  act(() => {
    items()
      .find((item) => item.key === 'permissions')!
      .onPress();
  });
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/explore-details',
    params: { address: app.address, permissions: '1' },
  });
});
it('reads saved state without exposing history removal in details', async () => {
  const saved = { ...app, desktopPosition: 0, lastUsedAt: 100 };
  mockAdded = true;
  mockState.entries = [saved];
  await act(async () => {
    renderer = create(render());
  });
  expect(membershipItem()).toMatchObject({ title: 'applications.remove_app', tone: 'danger' });
  expect(items().some((item) => item.key === 'remove')).toBe(false);
  act(() => {
    membershipItem().onPress();
  });
  expect(mockFavorite).toHaveBeenCalledWith(saved, false);
});
it('keeps the shared menu available while membership is loading', async () => {
  mockAdded = undefined;
  await act(async () => {
    renderer = create(render());
  });
  expect(renderer.root.findByType(HeaderActionMenuButton).props.symbol).toBe('ellipsis');
  expect(items().map((item) => item.key)).toEqual(['copy', 'permissions', 'share']);
});

it('invalidates a pending native selection when its intent, account or app changes', async () => {
  mockAdded = false;
  mockState.entries = [];
  await act(async () => {
    renderer = create(render());
  });
  const selectedKey = membershipItem().key;
  const scope = () => renderer.root.findByType(ScreenHeader).props.railItems[0].scope;
  const originalScope = scope();
  expect(renderer.root.findByType(ScreenHeader).props.railItems[0]).toMatchObject({
    symbol: 'Ellipsis',
    menu: expect.arrayContaining([expect.objectContaining({ key: selectedKey })]),
  });

  mockAdded = true;
  act(() => renderer.update(render()));
  expect(scope()).toEqual(originalScope);
  expect(membershipItem().title).toBe('applications.remove_app');
  expect(items().some((item) => item.key === selectedKey)).toBe(false);

  mockAdded = false;
  act(() => renderer.update(render(app, 'another-account')));
  expect(scope()).not.toEqual(originalScope);
  expect(membershipItem().key).not.toBe(selectedKey);

  act(() => renderer.update(render({ ...app, key: 'another-app' })));
  expect(scope()).not.toEqual(originalScope);
  expect(membershipItem().key).not.toBe(selectedKey);
});

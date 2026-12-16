import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { router } from 'expo-router';

import { AppScreen } from '@/components/common/AppScreen';
import { PageSearch } from '@/components/search/PageSearch';
import Contacts from '@/app/(app)/(tabs)/contacts';
import NewChat from '@/app/(app)/new-chat';
import NewGroup from '@/app/(app)/new-group';
import { AppButton } from '@/components/common/AppButton';
import { AppInput } from '@/components/common/AppInput';
import { ActionRow } from '@/components/common/ActionRow';
import { IdentityListItem } from '@/components/common/IdentityListItem';
import { ContactListItem } from '@/components/conversation/ContactListItem';
import { ContactSectionList } from '@/components/contacts/ContactSectionList';
import { resolveNostrUserInput } from '@/lib/nostr/user-input';
import { platform } from '@/platform';
import { groupService } from '@/services/group/group.service';

const mockEntries = [
  { pubkey: 'account', displayName: 'Note to Self' },
  ...Array.from({ length: 9 }, (_, i) => ({ pubkey: `contact-${i}` })),
];
const mockOpenDetail = jest.fn();
const mockNavigation = { addListener: () => () => {} };
let mockLoaded = true;
let mockUnreadRequests = false;
let mockPreference: 'light' | 'dark' = 'light';

jest.mock(
  '@solar-icons/react-native/category/users/Linear/UsersGroupRounded',
  () => ({ UsersGroupRounded: () => null }),
  { virtual: true },
);
jest.mock('lucide-react-native/icons/chevron-right', () => () => null);
jest.mock(
  '@solar-icons/react-native/category/users/Linear/UserPlus',
  () => ({ UserPlus: () => null }),
  { virtual: true },
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0 }) }));
jest.mock('@/components/common/FloatingIconButton', () => ({ FloatingIconButton: () => null }));
jest.mock('@/components/search/HeaderSearchButton', () => ({ HeaderSearchButton: () => null }));
jest.mock('@/components/search/PageSearch', () => ({
  PageSearch: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/conversation/ContactListItem', () => ({ ContactListItem: () => null }));
jest.mock('@/components/navigation/primary-pane-navigation', () => ({
  usePrimaryPaneNavigation: () => ({ open: mockOpenDetail, selection: {} }),
}));
jest.mock('@/hooks/use-primary-pane-focused', () => ({ usePrimaryPaneFocused: () => true }));
jest.mock('@/hooks/use-conversations', () => ({ useHasUnreadRequests: () => mockUnreadRequests }));
jest.mock('@/services/relay/personal-configs.service', () => ({
  syncPersonalConfigs: () => Promise.resolve(),
}));

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), push: jest.fn() },
  useNavigation: () => mockNavigation,
}));
jest.mock('react-native-reanimated', () => ({ useSharedValue: (value: number) => ({ value }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/common/AppScreen', () => ({
  AppScreen: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('@/components/common/AppInput', () => ({ AppInput: () => null }));
jest.mock('@/components/common/AppText', () => ({ AppText: () => null }));
jest.mock('@/components/common/ActionRow', () => ({ ActionRow: () => null }));
jest.mock('@/components/common/IdentityListItem', () => ({ IdentityListItem: () => null }));
jest.mock('@/components/common/ChromeDivider', () => ({ ChromeDivider: () => null }));
jest.mock('@/components/common/QrScanButton', () => ({ QrScanButton: () => null }));
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: () => null,
  useScreenHeaderClearance: () => 64,
}));
jest.mock('@/components/contacts/ContactSectionList', () => ({
  ContactSectionList: ({ ListHeaderComponent }: { ListHeaderComponent?: React.ReactNode }) =>
    ListHeaderComponent ?? null,
}));
jest.mock('@/hooks/use-contact-entries', () => ({
  useContactEntries: () => ({ entries: mockEntries, loaded: mockLoaded }),
}));
jest.mock('@/hooks/use-scrolled', () => ({
  useScrolled: () => ({ scrolled: false, scrollProps: {} }),
}));
jest.mock('@/lib/nostr/user-input', () => ({ resolveNostrUserInput: jest.fn() }));
jest.mock('@/platform', () => ({ platform: { confirmationDialog: { confirm: jest.fn() } } }));
jest.mock('@/services/group/group.service', () => ({
  groupService: { createLocalGroup: jest.fn() },
}));
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: (selector: (state: { activePubkey: string }) => unknown) =>
    selector({ activePubkey: 'account' }),
}));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockPreference }),
}));

describe('separate conversation creation tasks', () => {
  let renderer: ReactTestRenderer;
  beforeEach(() => {
    jest.clearAllMocks();
    mockLoaded = true;
    mockUnreadRequests = false;
    mockPreference = 'light';
  });
  afterEach(() => {
    act(() => renderer?.unmount());
  });

  it('keeps search and add on the rail when a request arrives', () => {
    const actions = () => renderer.root.findByType(AppScreen).props.floatingHeader.props.railItems;
    act(() => {
      renderer = create(<Contacts />);
    });
    expect(actions()[1].unreadDot).toBe(false);
    mockUnreadRequests = true;
    act(() => renderer.update(<Contacts />));
    expect(actions()).toMatchObject([
      { symbol: 'Search' },
      { symbol: 'UserPlus', unreadDot: true },
    ]);
    act(() => {
      actions()[1].onPress();
    });
    expect(mockOpenDetail).toHaveBeenCalledWith('/add-contact');
    act(() => {
      actions()[0].onPress();
    });
    expect(renderer.root.findByType(PageSearch).props.active).toBe(true);
  });

  it('places Note to Self below Group chats and excludes it from alphabetical rows', () => {
    act(() => {
      renderer = create(<Contacts />);
    });
    const list = renderer.root.findByType(ContactSectionList);
    expect(list.props.entries.map((entry: { pubkey: string }) => entry.pubkey)).not.toContain(
      'account',
    );
    const groups = list.findByType(IdentityListItem);
    const self = list.findByType(ContactListItem);
    expect(groups.props.title).toBe('group.list_title');
    expect(self.props).toMatchObject({
      counterpartyPubkey: 'account',
      displayName: 'Note to Self',
    });
    expect(groups.parent?.children).toEqual([groups, self]);
    act(() => {
      self.props.onPress();
    });
    expect(mockOpenDetail).toHaveBeenCalledWith('/chat/account');
  });

  it('opens a private chat immediately when a contact is tapped', () => {
    act(() => {
      renderer = create(<NewChat />);
    });
    const list = renderer.root.findByType(ContactSectionList);
    expect(list.props.contentTopInset).toBe(64);
    expect(list.props.selectedPubkeys).toBeUndefined();
    expect(list.props.entries.some((entry: { pubkey: string }) => entry.pubkey === 'account')).toBe(
      false,
    );
    act(() => {
      list.props.onSelect('contact-0');
    });
    expect(router.replace).toHaveBeenCalledWith('/chat/contact-0');
    expect(groupService.createLocalGroup).not.toHaveBeenCalled();
    expect(renderer.root.findByType(IdentityListItem).props.title).toBe('group.create_title');
    act(() => {
      renderer.root.findByType(IdentityListItem).props.onPress();
    });
    expect(router.push).toHaveBeenCalledWith('/new-group');
  });

  it('keeps the input mounted as the contact list loads', () => {
    mockLoaded = false;
    act(() => {
      renderer = create(<NewChat />);
    });
    const input = renderer.root.findByType(AppInput);
    act(() => {
      input.props.onChangeText('alice');
    });
    mockLoaded = true;
    act(() => renderer.update(<NewChat />));
    expect(renderer.root.findByType(AppInput)).toBe(input);
    expect(input.props.value).toBe('alice');
    expect(renderer.root.findByType(ContactSectionList).props.entries).toHaveLength(9);
  });

  it('resolves typed input through the private-chat action', async () => {
    jest
      .mocked(resolveNostrUserInput)
      .mockResolvedValue({ status: 'resolved', pubkey: 'resolved-user' });
    act(() => {
      renderer = create(<NewChat />);
    });
    act(() => {
      renderer.root.findByType(AppInput).props.onChangeText('person@example.com');
    });
    await act(async () => renderer.root.findByType(AppButton).props.onPress());
    expect(resolveNostrUserInput).toHaveBeenCalledWith('person@example.com');
    expect(router.replace).toHaveBeenCalledWith('/chat/resolved-user');
  });

  it('requires two selected contacts and creates a group instead of a private chat', async () => {
    jest
      .mocked(groupService.createLocalGroup)
      .mockResolvedValue({ conversationKey: 'group:test', groupId: 'test' });
    act(() => {
      renderer = create(<NewGroup />);
    });
    expect(renderer.root.findByType(ContactSectionList).props.contentTopInset).toBe(64);
    const action = () => renderer.root.findByType(ActionRow).props.confirm;
    const select = (pubkey: string) =>
      renderer.root.findByType(ContactSectionList).props.onSelect(pubkey);
    expect(action().disabled).toBe(true);
    await act(async () => select('contact-0'));
    expect(action().disabled).toBe(true);
    await act(async () => action().onPress());
    expect(groupService.createLocalGroup).not.toHaveBeenCalled();
    await act(async () => select('contact-1'));
    expect(router.replace).not.toHaveBeenCalled();
    expect(action().disabled).toBe(false);
    expect(renderer.root.findAllByType(AppInput)).toHaveLength(0);
    await act(async () => action().onPress());
    expect(groupService.createLocalGroup).toHaveBeenCalledWith('account', [
      'contact-0',
      'contact-1',
    ]);
    expect(router.replace).toHaveBeenCalledWith('/chat/group%3Atest');
  });

  it('retains the large-group warning and rejects a declined selection', async () => {
    jest.mocked(platform.confirmationDialog.confirm).mockResolvedValue(false);
    act(() => {
      renderer = create(<NewGroup />);
    });
    for (let i = 0; i < 7; i++) {
      await act(async () =>
        renderer.root.findByType(ContactSectionList).props.onSelect(`contact-${i}`),
      );
    }
    expect(platform.confirmationDialog.confirm).not.toHaveBeenCalled();
    await act(async () => renderer.root.findByType(ContactSectionList).props.onSelect('contact-7'));
    expect(platform.confirmationDialog.confirm).toHaveBeenCalledTimes(1);
    expect(renderer.root.findByType(ContactSectionList).props.selectedPubkeys.size).toBe(7);
  });

  it.each(['light', 'dark'] as const)('renders the group picker in %s mode', (preference) => {
    mockPreference = preference;
    act(() => {
      renderer = create(<NewGroup />);
    });
    expect(renderer.root.findByType(ContactSectionList).props.entries).toHaveLength(9);
    expect(renderer.root.findByType(ActionRow).props.confirm.label).toBe('group.create_with_count');
  });

  it('keeps group creation disabled while contacts are loading', () => {
    mockLoaded = false;
    act(() => {
      renderer = create(<NewGroup />);
    });
    expect(renderer.root.findAllByType(ContactSectionList)).toHaveLength(0);
    expect(renderer.root.findByType(ActionRow).props.confirm.disabled).toBe(true);
  });
});

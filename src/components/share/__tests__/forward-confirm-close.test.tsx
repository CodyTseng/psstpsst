import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AppButton } from '@/components/common/AppButton';
import { AppInput } from '@/components/common/AppInput';
import { ContactSectionList } from '@/components/contacts/ContactSectionList';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import type { ShareTarget } from '@/lib/share/share-target';

const mockSheet = jest.fn(
  (_props: { visible: boolean; onConfirm: () => void; onClosed: () => void }) => null,
);
const mockList = jest.fn(
  (_props: {
    header: React.ReactElement;
    contentTopInset: number;
    onSelect: (target: ShareTarget) => void;
  }) => _props.header,
);
const mockConversations: unknown[] = [];
const mockContacts = [{ pubkey: 'peer', displayName: 'Peer' }];
let mockContactsLoaded = true;
jest.mock('react-native-reanimated', () => ({
  useSharedValue: (value: number) => ({ value }),
  withTiming: (value: number) => value,
}));
jest.mock('@/hooks/use-conversations', () => ({
  useMainInboxConversations: () => ({ conversations: mockConversations, loaded: true }),
}));
jest.mock('@/hooks/use-contact-entries', () => ({
  useContactEntries: () => ({ entries: mockContacts, loaded: mockContactsLoaded }),
}));
jest.mock('@/components/common/use-focused-overlay-dismiss', () => ({
  useFocusedOverlayDismiss: jest.fn(),
}));
jest.mock('@/components/share/ShareConfirmSheet', () => ({
  ShareConfirmSheet: (props: Parameters<typeof mockSheet>[0]) => mockSheet(props),
}));
jest.mock('@/components/share/ConversationRecipientList', () => ({
  ConversationRecipientList: (props: Parameters<typeof mockList>[0]) => mockList(props),
}));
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
jest.mock('@/components/common/ScreenHeader', () => ({
  ScreenHeader: () => null,
  useScreenHeaderClearance: () => 64,
}));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('@/components/common/AppInput', () => ({ AppInput: () => null }));
jest.mock('@/components/contacts/ContactSectionList', () => ({
  ContactSectionList: ({ ListHeaderComponent }: { ListHeaderComponent: React.ReactNode }) =>
    ListHeaderComponent,
}));
jest.mock('@/components/share/SelectedRecipientsRow', () => ({
  SelectedRecipientsRow: () => null,
}));
jest.mock('lucide-react-native/icons/plus', () => () => null);
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/theme', () => ({
  useThemeColors: () => ({}),
  spacing: { lg: 16, md: 12, sm: 8 },
  uiDensity: { button: { sm: { horizontalPadding: 14 } } },
}));
const { ForwardRecipientScreen } = jest.requireActual<typeof import('../ForwardRecipientScreen')>(
  '../ForwardRecipientScreen',
);

it('keeps the new chat input mounted while contacts finish loading', () => {
  mockContactsLoaded = false;
  const screen = () => (
    <ForwardRecipientScreen
      accountPubkey="account"
      title="Forward"
      preview={null}
      supportedDeliveryKinds={new Set(['relay'])}
      sending={false}
      onConfirm={jest.fn()}
    />
  );
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(screen());
  });
  act(() => {
    renderer.root.findByType(AppButton).props.onPress();
  });
  const input = renderer.root.findByType(AppInput);
  act(() => {
    input.props.onChangeText('npub1');
  });
  mockContactsLoaded = true;
  act(() => renderer.update(screen()));
  expect(renderer.root.findByType(AppInput)).toBe(input);
  expect(input.props.value).toBe('npub1');
  expect(renderer.root.findByType(ContactSectionList).props.entries).toEqual(mockContacts);
  act(() => renderer.unmount());
});

it('scrolls behind the title until the first recipient is pinned', () => {
  const target: ShareTarget = { conversationKey: 'peer', deliveryKind: 'relay', name: 'Peer' };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <ForwardRecipientScreen
        accountPubkey="account"
        title="Forward"
        preview={null}
        supportedDeliveryKinds={new Set(['relay'])}
        sending={false}
        onConfirm={jest.fn()}
      />,
    );
  });
  const list = () => mockList.mock.lastCall![0];
  expect(list().contentTopInset).toBe(64);
  act(() => {
    renderer.root.findByType(ScreenHeader).props.right.props.onPress();
  });
  expect(list().contentTopInset).toBe(64);
  act(() => list().onSelect(target));
  expect(list().contentTopInset).toBe(0);
  act(() => list().onSelect(target));
  expect(list().contentTopInset).toBe(64);
  act(() => renderer.unmount());
});

it('closes the confirmation sheet before dispatching a send or navigation', () => {
  const onConfirm = jest.fn();
  const target: ShareTarget = { conversationKey: 'peer', deliveryKind: 'relay', name: 'Peer' };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <ForwardRecipientScreen
        accountPubkey="account"
        title="Forward"
        preview={null}
        supportedDeliveryKinds={new Set(['relay'])}
        sending={false}
        onConfirm={onConfirm}
      />,
    );
  });
  expect(renderer.root.findByType(ScreenHeader).props.right.props).toMatchObject({
    label: 'share.multi_select',
    compactInset: 14,
  });
  act(() => mockList.mock.lastCall![0].onSelect(target));
  expect(mockSheet.mock.lastCall![0].visible).toBe(true);
  act(() => mockSheet.mock.lastCall![0].onConfirm());
  expect(mockSheet.mock.lastCall![0].visible).toBe(false);
  expect(onConfirm).not.toHaveBeenCalled();
  act(() => mockSheet.mock.lastCall![0].onClosed());
  expect(onConfirm).toHaveBeenCalledWith([target]);
  act(() => mockSheet.mock.lastCall![0].onClosed());
  expect(onConfirm).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
});

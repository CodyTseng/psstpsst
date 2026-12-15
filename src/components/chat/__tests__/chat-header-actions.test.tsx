import { router } from 'expo-router';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform, StyleSheet, View } from 'react-native';

import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { GroupAvatar } from '@/components/common/GroupAvatar';
import { HeaderBackButton } from '@/components/common/HeaderBackButton';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { NoteToSelfAvatar } from '@/components/common/NoteToSelfAvatar';
import { SelfBadge } from '@/components/common/SelfBadge';
import {
  rememberConversationSnapshot,
  type ConversationSnapshot,
} from '@/lib/conversation/conversation-snapshot-cache';
import { unreadCountStore } from '@/services/conversation/unread-count.service';

import { uiDensity } from '@/theme';

import { ChatHeader } from '../ChatHeader';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0 }) }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('@/components/common/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/common/GroupAvatar', () => ({ GroupAvatar: () => null }));
jest.mock('@/components/common/ChromeBackdrop', () => ({ ChromeBackdrop: () => null }));
jest.mock('@/components/common/HeaderBackButton', () => ({ HeaderBackButton: () => null }));
jest.mock(
  '@solar-icons/react-native/category/notes/Linear/Notebook',
  () => ({ Notebook: () => null }),
  { virtual: true },
);
jest.mock('@/components/common/SelfBadge', () => ({ SelfBadge: () => null }));
jest.mock('@/hooks/use-contacts', () => ({ useContact: () => null }));
jest.mock('@/hooks/use-profile', () => ({ useProfile: () => null }));
jest.mock('@/hooks/use-group-presentation', () => ({
  useGroupPresentation: () => ({ title: 'Family', avatarMembers: [] }),
}));
jest.mock('@/stores/active-account.store', () => ({ useActiveAccount: () => 'account' }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: { accent: string; preference: string }) => unknown) =>
    select({ accent: 'blue', preference: 'light' }),
}));
jest.mock('@/services/conversation/unread-count.service', () => ({
  unreadCountStore: jest
    .requireActual<typeof import('zustand/vanilla')>('zustand/vanilla')
    .createStore(() => ({})),
}));
jest.mock('@/platform', () => ({ platform: {} }));

const accountPubkey = 'account';
const peer = 'a'.repeat(64);
const snapshot = {
  accountPubkey,
  conversationKey: peer,
  hasReplied: true,
  deleted: false,
  muted: false,
  unreadCount: 4,
} as ConversationSnapshot;

let renderer: ReactTestRenderer;
const count = () => renderer.root.findByType(HeaderBackButton).props.unreadCount;

it.each([false, true])(
  'protects the name and status only over a wallpaper (%s)',
  (overWallpaper) => {
    act(() => {
      renderer = create(
        <ChatHeader
          counterpartyPubkey={peer}
          fallbackName="Maya"
          proximityConnectionStatus="connected"
          overWallpaper={overWallpaper}
        />,
      );
    });
    const labels = renderer.root.findAllByType(AppText);
    expect(labels).toHaveLength(2);
    for (const label of labels) {
      const style = StyleSheet.flatten(label.props.style);
      const shadowKey = Platform.OS === 'web' ? 'textShadow' : 'textShadowColor';
      expect(!!style[shadowKey]).toBe(overWallpaper);
      expect(style.backgroundColor).toBeUndefined();
    }
  },
);

beforeEach(() => {
  jest.mocked(router.push).mockClear();
  unreadCountStore.setState({
    count: 11,
    fullCount: 11,
    accountPubkey,
    excludedConversationKey: null,
    indicatorsEnabled: true,
    indicatorsResolved: true,
  });
});

afterEach(() => {
  act(() => renderer?.unmount());
});

it('shows the other conversations count before deferred reads start', () => {
  rememberConversationSnapshot(snapshot);
  act(() => {
    renderer = create(
      <ChatHeader counterpartyPubkey={peer} conversationKey={peer} liveDataEnabled={false} />,
    );
  });
  expect(count()).toBe(7);
  act(() => {
    unreadCountStore.setState({ count: 7, excludedConversationKey: peer });
  });
  expect(count()).toBe(7);
});

it.each([{ muted: true }, { hasReplied: false }])(
  'does not subtract a conversation outside the unread total (%o)',
  (overrides) => {
    rememberConversationSnapshot({ ...snapshot, ...overrides });
    act(() => {
      renderer = create(
        <ChatHeader counterpartyPubkey={peer} conversationKey={peer} liveDataEnabled={false} />,
      );
    });
    expect(count()).toBe(11);
  },
);

it('uses the full aggregate when switching from a conversation that still has unread messages', () => {
  const nextPeer = 'c'.repeat(64);
  rememberConversationSnapshot({ ...snapshot, conversationKey: nextPeer, unreadCount: 3 });
  unreadCountStore.setState({ count: 7, fullCount: 11, excludedConversationKey: peer });
  act(() => {
    renderer = create(
      <ChatHeader
        counterpartyPubkey={nextPeer}
        conversationKey={nextPeer}
        liveDataEnabled={false}
      />,
    );
  });
  expect(count()).toBe(8);
  act(() => {
    unreadCountStore.setState({ count: 8, excludedConversationKey: nextPeer });
  });
  expect(count()).toBe(8);
});

it('opens direct conversation details from the centered title or trailing avatar', () => {
  act(() => {
    renderer = create(<ChatHeader counterpartyPubkey={peer} fallbackName="Maya" />);
  });
  const [title, avatar] = renderer.root.findAllByType(InteractivePressable);
  expect(title.findByType(AppText).props).toMatchObject({
    children: 'Maya',
    align: 'center',
    numberOfLines: 1,
  });
  expect(StyleSheet.flatten(title.props.style)).not.toHaveProperty('backgroundColor');
  expect(StyleSheet.flatten(title.props.style)).not.toHaveProperty('width');
  expect(avatar.findByType(FloatingMaterial)).toBeDefined();
  expect(avatar.findByType(Avatar).props).toMatchObject({
    pubkey: peer,
    size: uiDensity.headerActionSize - 4,
  });
  expect(StyleSheet.flatten(avatar.props.style)).toMatchObject({
    width: uiDensity.headerActionSize,
    height: uiDensity.headerActionSize,
    alignItems: 'center',
  });
  expect(StyleSheet.flatten(avatar.parent?.props.style)).toMatchObject({ end: 16 });
  act(() => {
    title.props.onPress();
    avatar.props.onPress();
  });
  expect(jest.mocked(router.push).mock.calls).toEqual([
    [`/profile/${peer}?chat=1`],
    [`/profile/${peer}?chat=1`],
  ]);
});

it('shows preview identity without exposing actions for real conversation details', () => {
  act(() => {
    renderer = create(
      <ChatHeader
        counterpartyPubkey={peer}
        fallbackName="Maya"
        liveDataEnabled={false}
        detailsEnabled={false}
      />,
    );
  });
  const [title, avatar] = renderer.root.findAllByType(InteractivePressable);
  expect(title.findByType(AppText).props.children).toBe('Maya');
  expect(avatar.findByType(Avatar).props.pubkey).toBe(peer);
  for (const control of [title, avatar]) {
    expect(control.props.disabled).toBe(true);
    expect(control.props.onPress).toBeUndefined();
    expect(control.props.accessibilityRole).toBeUndefined();
  }
  expect(renderer.root.findByType(HeaderBackButton).props.onBack).toEqual(expect.any(Function));
});

it('shows the note title, trailing verification glyph, and fixed avatar for the active account', () => {
  act(() => {
    renderer = create(<ChatHeader counterpartyPubkey={accountPubkey} fallbackName="Alice" />);
  });
  const [title, avatar] = renderer.root.findAllByType(InteractivePressable);
  const name = title.findByType(AppText);
  const badge = title.findByType(SelfBadge);
  expect(name.props.children).toBe('conversations.note_to_self');
  expect(badge.props.iconOnly).toBe(true);
  expect(name.parent?.children).toEqual([name, badge]);
  expect(avatar.findByType(NoteToSelfAvatar).props.size).toBe(uiDensity.headerActionSize - 4);
  expect(avatar.findAllByType(Avatar)).toHaveLength(0);
});

it('shows Nearby status on the second line and opens Nearby details from the avatar', () => {
  act(() => {
    renderer = create(
      <ChatHeader
        counterpartyPubkey={peer}
        identityKind="proximity"
        proximityDisplayName="Sophie"
        proximityConnectionStatus="connected"
      />,
    );
  });
  const [title, avatar] = renderer.root.findAllByType(InteractivePressable);
  expect(title.findAllByType(AppText).map((text) => text.props.children)).toEqual([
    'Sophie',
    'nearby.list_connected',
  ]);
  expect(title.findAllByType(AppText)[1].props).toMatchObject({ tone: 'success', align: 'center' });
  act(() => {
    avatar.props.onPress();
  });
  expect(router.push).toHaveBeenCalledWith({
    pathname: '/nearby-contact/[pubkey]',
    params: { pubkey: peer, name: 'Sophie' },
  });
});

it('opens group info from the group avatar', () => {
  act(() => {
    renderer = create(
      <ChatHeader
        counterpartyPubkey={null}
        conversationKey="group:family"
        groupMemberPubkeys={[peer]}
      />,
    );
  });
  const [title, avatar] = renderer.root.findAllByType(InteractivePressable);
  expect(title.findByType(AppText).props.children).toBe('Family');
  expect(avatar.findByType(GroupAvatar).props.size).toBe(32);
  act(() => {
    avatar.props.onPress();
  });
  expect(router.push).toHaveBeenCalledWith('/group/group%3Afamily');
});

it('reserves symmetric space for a wider back button with an unread badge', () => {
  act(() => {
    renderer = create(<ChatHeader counterpartyPubkey={peer} otherUnreadOverride={100} />);
  });
  const backSlot = renderer.root
    .findAllByType(View)
    .find((view) => typeof view.props.onLayout === 'function')!;
  act(() => {
    backSlot.props.onLayout({ nativeEvent: { layout: { width: 78 } } });
  });

  const slots = renderer.root
    .findAllByType(View)
    .map((view) => StyleSheet.flatten(view.props.style));
  expect(slots).toContainEqual(expect.objectContaining({ start: 98, end: 98 }));
});

it('waits only for the matching aggregate on a cold route and respects the unread preference', () => {
  const cold = 'b'.repeat(64);
  act(() => {
    renderer = create(
      <ChatHeader counterpartyPubkey={cold} conversationKey={cold} liveDataEnabled={false} />,
    );
  });
  expect(count()).toBe(0);
  act(() => unreadCountStore.setState({ count: 8, excludedConversationKey: cold }));
  expect(count()).toBe(8);
  act(() => unreadCountStore.setState({ indicatorsEnabled: false }));
  expect(count()).toBe(0);
});

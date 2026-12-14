import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { AppTabs } from '../AppTabs.ios';
import { NativeTabAvatar } from '../NativeTabAvatar';

let mockPicture: string | null = 'https://example.com/old.png';
let mockScreenshotPreviewEnabled = false;
let mockBadges = { displayedTotalUnread: 0, quietRequests: false, unreadRequests: 0 };

jest.mock('expo-router/unstable-native-tabs', () => {
  const pass = ({ children }: { children: React.ReactNode }) => children;
  const Trigger = Object.assign(pass, { Icon: () => null, Label: () => null, Badge: () => null });
  return {
    NativeTabs: Object.assign(({ children }: { children: React.ReactNode }) => children, {
      Trigger,
    }),
  };
});
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 34 }) }));
jest.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ picture: mockPicture }) }));
jest.mock('@/i18n/direction', () => ({ useLanguageDirection: () => 'ltr' }));
jest.mock('@/stores/active-account.store', () => ({
  useActiveAccount: (select: (state: { activePubkey: string }) => unknown) =>
    select({ activePubkey: 'account' }),
}));
jest.mock('@/stores/screenshot-preview.store', () => ({
  useScreenshotPreviewStore: (select: (state: { enabled: boolean }) => unknown) =>
    select({ enabled: mockScreenshotPreviewEnabled }),
}));
jest.mock('@/theme', () => ({ useEffectiveColorScheme: () => 'dark' }));
jest.mock('../NativeTabAvatar', () => ({ NativeTabAvatar: () => null }));
jest.mock('../primary-pane-navigation', () => ({
  PrimaryPaneNavigationProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../use-tab-badges', () => ({ useTabBadges: () => mockBadges }));

it('shows a compact icon dot only for quiet unread requests and keeps numeric badges native', () => {
  let renderer!: ReactTestRenderer;
  const screens = () => renderer.root.findAllByType(NativeTabs.Trigger);
  const contacts = () => screens().find((tab) => tab.props.name === 'contacts')!;
  const contactsIcon = () => contacts().findByType(NativeTabs.Trigger.Icon).props;
  const badges = () => contacts().findAllByType(NativeTabs.Trigger.Badge);

  try {
    mockBadges = { displayedTotalUnread: 18, quietRequests: true, unreadRequests: 3 };
    act(() => {
      renderer = create(<AppTabs />);
    });
    expect(contactsIcon().renderingMode).toBe('original');
    expect(badges()).toHaveLength(0);
    expect(contacts().props.accessibilityLabel).toContain('conversations.unread');
    expect(
      screens()
        .find((tab) => tab.props.name === 'index')!
        .findByType(NativeTabs.Trigger.Badge).props.children,
    ).toBe('18');

    mockBadges = { ...mockBadges, quietRequests: false };
    act(() => renderer.update(<AppTabs />));
    expect(contactsIcon().renderingMode).toBe('template');
    expect(badges()[0].props.children).toBe('3');
    expect(contacts().props.accessibilityLabel).toBeUndefined();

    mockBadges = { ...mockBadges, quietRequests: true, unreadRequests: 0 };
    act(() => renderer.update(<AppTabs />));
    expect(contactsIcon().renderingMode).toBe('template');
    expect(badges()).toHaveLength(0);
  } finally {
    act(() => renderer?.unmount());
    mockBadges = { displayedTotalUnread: 0, quietRequests: false, unreadRequests: 0 };
  }
});

it('clears a removed account picture while the new avatar capture is pending', () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<AppTabs />);
  });
  const avatarIcon = () =>
    renderer.root
      .findAllByType(NativeTabs.Trigger)
      .find((tab) => tab.props.name === 'me')!
      .findByType(NativeTabs.Trigger.Icon).props;
  const capture = (uri: string) => {
    act(() => {
      renderer.root.findByType(NativeTabAvatar).props.onCapture({ uri });
    });
  };

  try {
    capture('data:image/png;base64,old');
    expect(avatarIcon().src).toEqual({ uri: 'data:image/png;base64,old' });

    mockPicture = null;
    act(() => renderer.update(<AppTabs />));
    expect(avatarIcon()).toEqual({ sf: 'person.fill' });

    capture('data:image/png;base64,gradient');
    expect(avatarIcon()).toMatchObject({
      src: { uri: 'data:image/png;base64,gradient' },
      renderingMode: 'original',
    });
  } finally {
    act(() => renderer.unmount());
    mockPicture = 'https://example.com/old.png';
  }
});

it('uses the bundled account avatar only during screenshot preview', () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<AppTabs />);
  });
  const picture = () => renderer.root.findByType(NativeTabAvatar).props.picture;

  try {
    expect(picture()).toBe(mockPicture);
    mockScreenshotPreviewEnabled = true;
    act(() => renderer.update(<AppTabs />));
    expect(picture()).toBe(require('../../../../assets/images/marketing/avatars/capture-self.png'));

    mockScreenshotPreviewEnabled = false;
    act(() => renderer.update(<AppTabs />));
    expect(picture()).toBe(mockPicture);
  } finally {
    mockScreenshotPreviewEnabled = false;
    act(() => renderer.unmount());
  }
});

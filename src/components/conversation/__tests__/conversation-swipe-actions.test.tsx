import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { conversationRowTextInset, spacing } from '@/theme';

import { ContextMenu } from '@/components/common/ContextMenu';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { InteractionOverlay } from '@/components/common/InteractionOverlay';
import { NearbyBadge } from '@/components/common/NearbyBadge';
import { NoteToSelfAvatar } from '@/components/common/NoteToSelfAvatar';
import { SelfBadge } from '@/components/common/SelfBadge';
import { SwipeAction, SwipeActionSurface } from '@/components/common/swipe-action';
import { conversationSwipeColors } from '@/theme/swipe-actions';

import { ConversationListItem } from '../ConversationListItem';

jest.mock(
  '@solar-icons/react-native/category/messages/Linear/ChatRoundDots',
  () => ({ ChatRoundDots: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/messages/Linear/ChatRound',
  () => ({ ChatRound: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/notifications/Linear/Bell',
  () => ({ Bell: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/notifications/Bold/BellOff',
  () => ({ BellOff: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/notifications/Linear/BellOff',
  () => ({ BellOff: () => null }),
  { virtual: true },
);
jest.mock('@solar-icons/react-native/category/ui/Linear/Pin', () => ({ Pin: () => null }), {
  virtual: true,
});
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/TrashBinTrash',
  () => ({ TrashBinTrash: () => null }),
  { virtual: true },
);
jest.mock('@/components/blocked/BlockedBadge', () => ({ BlockedBadge: () => null }));
jest.mock('@/components/common/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/common/GroupAvatar', () => ({ GroupAvatar: () => null }));
jest.mock('@/components/common/NearbyBadge', () => ({ NearbyBadge: () => null }));
jest.mock(
  '@solar-icons/react-native/category/notes/Linear/Notebook',
  () => ({ Notebook: () => null }),
  { virtual: true },
);
jest.mock('@/components/common/SelfBadge', () => ({ SelfBadge: () => null }));
jest.mock('@/components/common/ContextMenu', () => ({
  ContextMenu: () => null,
  CONTEXT_MENU_ICON_SIZE: { pointer: 16 },
}));
jest.mock('@/components/chat/MessagePreviewText', () => ({ MessagePreviewText: () => null }));
jest.mock('../ConversationTimestamp', () => ({ ConversationTimestamp: () => null }));
jest.mock('@/hooks/use-blocked', () => ({ useIsBlocked: () => false }));
let mockContact: { accountPubkey: string; pubkey: string; petname: string } | null | undefined;
jest.mock('@/db/client', () => ({
  db: jest.requireActual('drizzle-orm/sqlite-proxy').drizzle(async () => ({ rows: [] })),
}));
jest.mock('@/db/use-live-query', () => ({
  useLiveQuery: (_query: unknown, [, pubkey, enabled]: [string, string, boolean]) => {
    const resolved = enabled && !!pubkey && mockContact !== undefined;
    return {
      data: mockContact ? [mockContact] : [],
      isResolved: resolved,
      updatedAt: resolved ? new Date() : undefined,
    };
  },
}));
jest.mock('@/hooks/use-profile', () => ({ useProfile: () => null }));
jest.mock('@/hooks/use-group-presentation', () => ({ useGroupPresentation: () => ({}) }));
jest.mock('@/hooks/use-electron-file-drop', () => ({ useElectronFileDrop: () => ({}) }));
jest.mock('@/stores/active-account.store', () => ({ useActiveAccount: () => 'account' }));
jest.mock('@/stores/drafts.store', () => ({ useDraftsStore: () => '' }));
jest.mock('@/stores/proximity.store', () => ({ useProximityStore: () => 'disconnected' }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: { accent: string; preference: string }) => unknown) =>
    select({ accent: 'blue', preference: 'light' }),
}));
jest.mock('@/lib/platform', () => ({ IS_ELECTRON: true, IS_WEB: false }));
let mockRTL = false;
jest.mock('@/i18n/direction', () => ({
  ...jest.requireActual('@/i18n/direction'),
  useIsRTL: () => mockRTL,
}));
jest.mock('@/lib/haptics', () => ({ impact: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    default: { View },
    Easing: { bezier: () => (value: number) => value },
    ReduceMotion: { System: 'system' },
    interpolate: (value: number, _: number[], output: number[]) =>
      output[0] + value * (output[1] - output[0]),
    useAnimatedStyle: (style: () => object) => style(),
    useSharedValue: (value: number) => React.useRef({ value }).current,
    withTiming: (value: number) => value,
    __esModule: true,
  };
});
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  class MockSwipeable extends React.Component<{
    children: React.ReactNode;
    renderLeftActions: () => React.ReactNode;
    renderRightActions: () => React.ReactNode;
  }> {
    close = jest.fn();
    render() {
      return (
        <>
          {this.props.renderLeftActions()}
          {this.props.renderRightActions()}
          {this.props.children}
        </>
      );
    }
  }
  return { __esModule: true, default: MockSwipeable };
});

describe('conversation swipe actions', () => {
  let renderer: ReactTestRenderer | undefined;
  const onOpen = jest.fn();
  const onDelete = jest.fn();
  const onToggle = jest.fn();
  const row = (extra: Partial<ComponentProps<typeof ConversationListItem>> = {}) => (
    <ConversationListItem
      conversationKey="peer"
      counterpartyPubkey={null}
      conversationName="Test"
      lastMessagePreview={null}
      updatedAt={null}
      unreadCount={0}
      muted={false}
      onPress={onOpen}
      onDelete={onDelete}
      onToggleMute={onToggle}
      onTogglePin={onToggle}
      {...extra}
    />
  );
  const swipeable = () => renderer!.root.findByType(Swipeable);
  const button = (label: string) =>
    renderer!.root
      .findAllByType(InteractivePressable)
      .find((node) => node.props.accessibilityLabel === label);

  afterEach(() => {
    act(() => renderer?.unmount());
    mockContact = undefined;
    jest.clearAllMocks();
  });

  describe('mobile row feedback', () => {
    const touch = {
      currentTarget: { measure: (done: (...args: number[]) => void) => done(0, 0, 320, 72, 0, 0) },
      persist: jest.fn(),
      nativeEvent: { pageX: 40, pageY: 50 },
    };
    const responder = () =>
      renderer!.root
        .findAllByType(View)
        .find(
          (node) =>
            node.props.accessibilityState?.selected === false && node.props.onResponderGrant,
        )!.props;
    const overlays = () => renderer!.root.findAllByType(InteractionOverlay);

    beforeEach(() => {
      jest.useFakeTimers();
      jest.replaceProperty(jest.requireMock('@/lib/platform'), 'IS_ELECTRON', false);
      act(() => {
        renderer = create(row());
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
      jest.useRealTimers();
    });

    it('never highlights or opens when scrolling takes over the touch', () => {
      act(() => {
        responder().onResponderGrant(touch);
      });
      act(() => {
        jest.advanceTimersByTime(120);
      });
      expect(overlays()).toHaveLength(0);
      act(() => {
        responder().onResponderTerminate(touch);
      });
      act(() => {
        jest.advanceTimersByTime(500);
      });
      expect(overlays()).toHaveLength(0);
      expect(onOpen).not.toHaveBeenCalled();
    });

    it('clears the highlight as soon as scrolling takes over a held row', () => {
      act(() => {
        responder().onResponderGrant(touch);
      });
      act(() => {
        jest.advanceTimersByTime(160);
      });
      expect(overlays()).toHaveLength(1);
      act(() => {
        responder().onResponderTerminate(touch);
      });
      expect(overlays()).toHaveLength(0);
    });

    it('does not leave a highlight after consecutive scrolls on the same row', () => {
      for (const duration of [160, 60]) {
        act(() => {
          responder().onResponderGrant(touch);
        });
        act(() => {
          jest.advanceTimersByTime(duration);
        });
        act(() => {
          responder().onResponderTerminate(touch);
        });
        act(() => {
          jest.advanceTimersByTime(80);
        });
      }
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(overlays()).toHaveLength(0);
    });

    it('cancels long press when the finger moves before the highlight', () => {
      act(() => {
        responder().onResponderGrant(touch);
      });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      act(() => {
        responder().onResponderMove({ ...touch, nativeEvent: { pageX: 58, pageY: 50 } });
      });
      act(() => {
        jest.advanceTimersByTime(400);
      });
      expect(renderer!.root.findAllByType(ContextMenu).length).toBe(0);
    });

    it('opens on quick release without waiting for the highlight', () => {
      act(() => {
        responder().onResponderGrant(touch);
      });
      act(() => {
        responder().onResponderRelease(touch);
      });
      expect(onOpen).toHaveBeenCalledTimes(1);
      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(overlays()).toHaveLength(0);
    });

    it('highlights a held touch and opens the long-press menu on time', () => {
      act(() => {
        responder().onResponderGrant(touch);
      });
      act(() => {
        jest.advanceTimersByTime(150);
      });
      expect(overlays()).toHaveLength(1);
      act(() => {
        jest.advanceTimersByTime(350);
      });
      expect(renderer!.root.findByType(ContextMenu)).toBeDefined();
      act(() => {
        responder().onResponderRelease(touch);
      });
      expect(onOpen).not.toHaveBeenCalled();
    });
  });

  it('shows the local name and picture before row subscriptions resolve', () => {
    const direct = {
      counterpartyPubkey: 'peer',
      conversationName: null,
      peerProfile: { pubkey: 'peer', name: 'Name', displayName: 'Display', picture: 'avatar.png' },
    };
    act(() => {
      renderer = create(row(direct));
    });
    expect(renderer!.root.findByType(Avatar).props).toMatchObject({
      name: 'Display',
      picture: 'avatar.png',
    });
    const peerContact = { accountPubkey: 'account', pubkey: 'peer', petname: 'Nickname' };
    act(() => {
      renderer!.update(row({ ...direct, peerContact }));
    });
    expect(renderer!.root.findByType(Avatar).props.name).toBe('Nickname');
    act(() => {
      renderer!.update(row({ ...direct, peerContact: { ...peerContact, accountPubkey: 'other' } }));
    });
    expect(renderer!.root.findByType(Avatar).props.name).toBe('Display');
    mockContact = null;
    act(() => {
      renderer!.update(row({ ...direct, peerContact }));
    });
    expect(renderer!.root.findByType(Avatar).props.name).toBe('Display');
  });

  it.each([
    [null, 'Added', 'Added'],
    ['Old', 'Updated', 'Updated'],
    ['Deleted', null, 'Display'],
  ])(
    'prefers the new inbox snapshot over cached %s until the current contact resolves',
    (old, next, expected) => {
      const pubkey = 'peer-' + expected;
      const contact = (petname: string | null) =>
        petname ? { accountPubkey: 'account', pubkey, petname } : null;
      const direct = {
        conversationKey: pubkey,
        counterpartyPubkey: pubkey,
        conversationName: null,
        peerProfile: { pubkey, name: null, displayName: 'Display', picture: null },
      };
      mockContact = contact(old);
      act(() => {
        renderer = create(row(direct));
      });
      act(() => renderer!.unmount());

      mockContact = undefined;
      act(() => {
        renderer = create(row({ ...direct, peerContact: contact(next) }));
      });
      expect(renderer!.root.findByType(Avatar).props.name).toBe(expected);
      mockContact = contact('Live');
      act(() => renderer!.update(row({ ...direct, peerContact: contact(next), unreadCount: 1 })));
      expect(renderer!.root.findByType(Avatar).props.name).toBe('Live');
    },
  );

  it('aligns the Electron row and its text separator to the shared page gutter', () => {
    act(() => {
      renderer = create(row());
    });
    const pressable = renderer!.root
      .findAllByType(InteractivePressable)
      .find((node) => node.props.accessibilityState?.selected !== undefined);
    expect(StyleSheet.flatten(pressable?.props.style)).toMatchObject({
      height: 56,
      paddingHorizontal: spacing.lg,
      gap: spacing.sm,
    });
    expect(renderer!.root.findByType(Avatar).props.size).toBe(36);
    expect(conversationRowTextInset).toBe(spacing.lg + 36 + spacing.sm);
  });

  it('places the Nearby badge immediately after the peer name', () => {
    act(() => {
      renderer = create(
        row({ counterpartyPubkey: 'peer', identityKind: 'proximity', muted: true }),
      );
    });
    const name = renderer!.root.findByProps({ children: 'Test', weight: 'semibold' });
    const badge = renderer!.root.findByType(NearbyBadge);
    const siblings = name.parent!.children;
    expect(siblings.indexOf(badge)).toBe(siblings.indexOf(name) + 1);
  });

  it('uses the note title and fixed avatar with a trailing verification glyph', () => {
    act(() => {
      renderer = create(row({ counterpartyPubkey: 'account' }));
    });
    const name = renderer!.root
      .findAllByType(AppText)
      .find((node) => node.props.children === 'conversations.note_to_self');
    expect(name?.props).toMatchObject({ variant: 'body', weight: 'semibold' });
    const badge = renderer!.root.findByType(SelfBadge);
    expect(badge.props.iconOnly).toBe(true);
    expect(renderer!.root.findByType(NoteToSelfAvatar).props.size).toBe(36);
    expect(renderer!.root.findAllByType(Avatar)).toHaveLength(0);
    expect(name?.parent).toBe(badge.parent);
    expect(StyleSheet.flatten(badge.parent?.props.style)).toMatchObject({ gap: spacing.xs });
    expect(badge.parent?.children.indexOf(badge)).toBeGreaterThan(
      badge.parent?.children.indexOf(name!) ?? -1,
    );
  });

  it('keeps a peer named Note to Self unverified', () => {
    act(() => {
      renderer = create(row({ conversationName: 'Note to Self' }));
    });
    expect(renderer!.root.findAllByType(SelfBadge)).toHaveLength(0);
    expect(renderer!.root.findAllByType(NoteToSelfAvatar)).toHaveLength(0);
  });

  it('uses neutral foregrounds and puts each action tint on its capsule', () => {
    act(() => {
      renderer = create(row({ onToggleUnread: onToggle }));
    });
    const actions = renderer!.root.findAllByType(SwipeAction).map(({ props }) => ({
      label: props.label,
      fill: props.bgRest,
      color: props.color,
      icon: props.icon.props.color,
    }));
    const { read, pin, mute, delete: removal } = conversationSwipeColors;
    expect(actions).toEqual([
      {
        label: 'conversations.unread',
        fill: read.fill,
        color: read.foreground,
        icon: read.foreground,
      },
      { label: 'conversations.pin', fill: pin.fill, color: pin.foreground, icon: pin.foreground },
      {
        label: 'conversations.mute',
        fill: mute.fill,
        color: mute.foreground,
        icon: mute.foreground,
      },
    ]);
    expect(
      renderer!.root.findAllByType(SwipeActionSurface).map(({ props }) => props.color),
    ).toEqual([read.fill, pin.fill, mute.fill, removal.fill]);
  });

  it('keeps physical swipe offsets left-to-right and mirrors the action content on RTL web', () => {
    const os = jest.replaceProperty(jest.requireMock('@/lib/platform'), 'IS_WEB', true);
    mockRTL = true;
    try {
      act(() => {
        renderer = create(row());
      });
      expect(swipeable().props.containerStyle).toEqual({ writingDirection: 'ltr' });
      expect(swipeable().props.childrenContainerStyle).toEqual({ writingDirection: 'rtl' });
      expect(renderer!.root.findAllByType(SwipeAction).map((node) => node.props.label)).toEqual([
        'conversations.mute',
        'conversations.pin',
      ]);
    } finally {
      mockRTL = false;
      os.restore();
    }
  });

  it('builds the list menu from current state and requests deletion on one tap', () => {
    act(() => {
      renderer = create(
        row({ muted: true, pinned: true, unreadCount: 3, onToggleUnread: onToggle }),
      );
    });
    const trigger = renderer!.root
      .findAllByType(InteractivePressable)
      .find((node) => node.props.onContextMenu);
    act(() => {
      trigger!.props.onContextMenu({ pageX: 20, pageY: 60 });
    });
    const items = renderer!.root.findByType(ContextMenu).props.items as ComponentProps<
      typeof ContextMenu
    >['items'];
    expect(items.map((item) => item.title)).toEqual([
      'conversations.read',
      'conversations.unpin',
      'conversations.unmute',
      'conversations.delete',
    ]);
    items[0].onPress();
    expect(onToggle).toHaveBeenCalledWith('peer', 3);
    act(() => {
      items[3].onPress();
    });
    expect(onDelete).toHaveBeenCalledWith('peer');
  });

  it('keeps the avatar mounted when unread actions resolve on a closed row', () => {
    const direct = { counterpartyPubkey: 'peer', conversationPicture: 'avatar.png' };
    act(() => {
      renderer = create(row(direct));
    });
    const avatar = renderer!.root.findByType(Avatar);
    const instance = swipeable().instance;
    act(() => renderer!.update(row({ ...direct, onToggleUnread: onToggle })));
    expect(renderer!.root.findByType(Avatar) === avatar).toBe(true);
    expect(swipeable().instance === instance).toBe(true);
    expect(renderer!.root.findAllByType(SwipeAction).map((node) => node.props.label)).toEqual([
      'conversations.unread',
      'conversations.pin',
      'conversations.mute',
    ]);
    act(() => renderer!.update(row(direct)));
    expect(renderer!.root.findByType(Avatar) === avatar).toBe(true);
    expect(renderer!.root.findAllByType(SwipeAction).map((node) => node.props.label)).toEqual([
      'conversations.pin',
      'conversations.mute',
    ]);
  });

  it('clears confirmation, the open registration and drag suppression when actions change', () => {
    act(() => {
      renderer = create(row({ onToggleUnread: onToggle }));
    });
    const previous = swipeable();
    const previousInstance = previous.instance;
    const finishPrevious = previous.props.onSwipeableClose;
    act(() => {
      previous.props.onSwipeableOpenStartDrag('right');
      previous.props.onSwipeableWillOpen('right');
      button('conversations.delete')!.props.onPress();
    });
    expect(button('conversations.confirm_delete')).toBeDefined();
    expect(onDelete).not.toHaveBeenCalled();

    act(() => {
      renderer!.update(row());
    });
    expect(button('conversations.confirm_delete')).toBeUndefined();
    expect(button('conversations.delete')).toBeDefined();
    expect(swipeable().instance).not.toBe(previousInstance);
    act(() => {
      renderer!.root
        .findAllByType(InteractivePressable)
        .find((node) => node.props.accessibilityState?.selected === false)!
        .props.onPress();
    });
    expect(onOpen).toHaveBeenCalledTimes(1);

    act(() => {
      swipeable().props.onSwipeableWillOpen('right');
      button('conversations.delete')!.props.onPress();
      finishPrevious('right');
    });
    expect(button('conversations.confirm_delete')).toBeDefined();
    expect(onDelete).not.toHaveBeenCalled();
    act(() => {
      button('conversations.confirm_delete')!.props.onPress();
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('cancels inline deletion confirmation when the swipe closes', () => {
    act(() => {
      renderer = create(row());
    });
    const current = swipeable();
    act(() => {
      current.props.onSwipeableWillOpen('right');
      button('conversations.delete')!.props.onPress();
    });
    expect(button('conversations.confirm_delete')).toBeDefined();
    expect(onDelete).not.toHaveBeenCalled();
    act(() => {
      current.props.onSwipeableClose('right');
    });
    expect(button('conversations.confirm_delete')).toBeUndefined();
    expect(button('conversations.delete')).toBeDefined();
    expect(onDelete).not.toHaveBeenCalled();
  });
});

import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ScrollView, StyleSheet, View } from 'react-native';

import { AppButton } from '@/components/common/AppButton';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { EdgeFade } from '@/components/common/EdgeFade';
import type { DeliveryCopy, MessageDelivery } from '@/stores/delivery-status.store';
import { useMessageDelivery } from '@/hooks/use-message-deliveries';
import { spacing, uiDensity } from '@/theme';
import { darkPalette, lightPalette } from '@/theme/palette';

import {
  DeliveryCopyDetail,
  DeliveryCopyTab,
  DeliveryCopyTabs,
  DeliverySummaryRow,
  orderDeliveryCopies,
  MessageDetailSheet,
} from '../MessageDetailSheet';

jest.mock(
  'lucide-react-native/icons/chevron-down',
  () => ({
    __esModule: true,
    default: () => null,
  }),
  { virtual: true },
);
jest.mock(
  'lucide-react-native/icons/chevron-up',
  () => ({
    __esModule: true,
    default: () => null,
  }),
  { virtual: true },
);
jest.mock(
  'lucide-react-native/icons/check',
  () => ({
    __esModule: true,
    default: () => null,
  }),
  { virtual: true },
);
jest.mock(
  'lucide-react-native/icons/timer',
  () => ({
    __esModule: true,
    default: () => null,
  }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/Copy',
  () => ({
    Copy: () => null,
  }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/DangerCircle',
  () => ({
    DangerCircle: () => null,
  }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/time/Linear/ClockCircle',
  () => ({
    ClockCircle: () => null,
  }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/devices/Linear/ServerSquare',
  () => ({
    ServerSquare: () => null,
  }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/messages/Linear/Pen2',
  () => ({
    Pen2: () => null,
  }),
  { virtual: true },
);
jest.mock('@/components/common/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/common/BottomSheetSurface', () => ({
  BottomSheetSurface: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/components/common/EdgeFade', () => ({ EdgeFade: () => null }));
jest.mock('@/hooks/use-message-deliveries', () => ({
  useMessageDelivery: jest.fn(() => null),
}));
jest.mock('@/hooks/use-clipboard', () => ({
  useClipboard: () => ({ copyText: jest.fn(), copied: false, resetCopied: jest.fn() }),
}));
jest.mock('@/lib/time', () => ({ formatDetailTimestamp: (seconds: number) => `time ${seconds}` }));
let mockThemePreference: 'light' | 'dark' = 'dark';
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockThemePreference }),
}));
jest.mock('@/hooks/use-profile', () => ({ useProfile: () => null }));
jest.mock('@/hooks/use-contacts', () => ({ useContact: () => null }));
jest.mock('@/i18n/direction', () => ({
  useLanguageDirection: () => 'ltr',
  getLanguageDirection: () => 'ltr',
}));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

describe('DeliveryCopyDetail', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('expands a failed relay reason without putting retry in the target detail', () => {
    const copy: DeliveryCopy = {
      recipient: 'recipient-pubkey',
      self: false,
      relays: [
        {
          url: 'wss://relay.example',
          status: 'failed',
          error: 'connection refused',
        },
      ],
    };

    act(() => {
      renderer = create(<DeliveryCopyDetail accountPubkey="account-pubkey" copy={copy} />);
    });

    const hasReason = () =>
      renderer!.root
        .findAllByType(AppText)
        .some((node) => node.props.children === 'connection refused');
    expect(hasReason()).toBe(false);

    const relayRow = renderer!.root.findAllByProps({
      accessibilityLabel: 'relay.example',
    })[0];
    act(() => {
      void relayRow.props.onPress();
    });
    expect(hasReason()).toBe(true);

    const resend = renderer!.root
      .findAllByType(AppButton)
      .find((button) => button.props.label === 'delivery.resend');
    expect(resend).toBeUndefined();
  });
});

describe('DeliverySummaryRow', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('keeps one height while the retry-all action appears and disappears', () => {
    const onRetry = jest.fn();
    act(() => {
      renderer = create(<DeliverySummaryRow label="Delivered" onRetry={onRetry} />);
    });

    const summaryHeight = () => {
      const row = renderer!.root.findAll(
        (node) => StyleSheet.flatten(node.props.style)?.minHeight != null,
      )[0];
      return StyleSheet.flatten(row.props.style).minHeight;
    };
    const heightWithRetry = summaryHeight();
    const retry = renderer!.root
      .findAllByType(AppButton)
      .find((button) => button.props.label === 'delivery.resend');
    expect(retry).toBeDefined();
    act(() => {
      void retry!.props.onPress();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);

    act(() => {
      renderer!.update(<DeliverySummaryRow label="Delivered" />);
    });
    expect(summaryHeight()).toBe(heightWithRetry);
    expect(
      renderer!.root
        .findAllByType(AppButton)
        .some((button) => button.props.label === 'delivery.resend'),
    ).toBe(false);
  });
});

it.each([
  ['light', lightPalette],
  ['dark', darkPalette],
] as const)(
  'uses matching rows with the disappearance deadline first in %s mode',
  (preference, palette) => {
    mockThemePreference = preference;
    const rumor = {
      id: 'timed',
      pubkey: 'peer',
      kind: 14,
      tags: [],
      content: 'hello',
      created_at: 100,
    };
    const render = (rumorId: string | null, expiresAt: number | null) => (
      <MessageDetailSheet
        accountPubkey="self"
        rumorId={rumorId}
        rumor={rumor}
        expiresAt={expiresAt}
        isSelf={false}
        onClose={jest.fn()}
      />
    );
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(render(rumor.id, null));
    });
    const text = () => renderer.root.findAllByType(AppText).map((node) => node.props.children);
    try {
      expect(text()).not.toContain('message_detail.expires_at');
      act(() => renderer.update(render(rumor.id, 130_000)));
      expect(text().slice(0, 4)).toEqual([
        'message_detail.expires_at',
        'time 130',
        'message_detail.time',
        'time 100',
      ]);
      const timestampRows = renderer.root
        .findAllByType(View)
        .filter(
          (node) => StyleSheet.flatten(node.props.style)?.backgroundColor === palette.insetFill,
        );
      expect(
        timestampRows.slice(0, 2).map((row) => ({
          direction: StyleSheet.flatten(row.props.style).flexDirection,
          text: row.findAllByType(AppText).map((node) => node.props.children),
          tone: row.findAllByType(AppText)[1].props.tone,
        })),
      ).toEqual([
        { direction: 'row', text: ['message_detail.expires_at', 'time 130'], tone: 'danger' },
        { direction: 'row', text: ['message_detail.time', 'time 100'], tone: 'default' },
      ]);
      act(() => renderer.update(render(null, null)));
      expect(text()).toContain('time 130');
      act(() => renderer.update(render('ordinary', null)));
      expect(text()).not.toContain('message_detail.expires_at');
    } finally {
      act(() => renderer.unmount());
      mockThemePreference = 'dark';
    }
  },
);

describe('persistent message resend', () => {
  it.each([null, 'queued', 'signing', 'sending', 'sent', 'partial', 'failed'] as const)(
    'offers exactly one resend for an own message with %s delivery',
    (phase) => {
      jest.mocked(useMessageDelivery).mockReturnValue(
        phase
          ? ({
              rumorId: 'rumor',
              phase,
              copies: [],
            } as MessageDelivery)
          : null,
      );
      const onRetryAll = jest.fn();
      let renderer: ReactTestRenderer;
      act(() => {
        renderer = create(
          <MessageDetailSheet
            accountPubkey="self"
            rumorId="rumor"
            isSelf
            onRetryAll={onRetryAll}
            onClose={jest.fn()}
          />,
        );
      });
      const actions = renderer!.root
        .findAllByType(AppButton)
        .filter((button) => button.props.label === 'delivery.resend');
      expect(actions).toHaveLength(1);
      act(() => {
        void actions[0].props.onPress();
      });
      expect(onRetryAll).toHaveBeenCalledTimes(1);
      act(() => renderer!.unmount());
    },
  );

  it('does not expose resend for a received message', () => {
    let renderer: ReactTestRenderer;
    act(() => {
      renderer = create(
        <MessageDetailSheet
          accountPubkey="self"
          rumorId="rumor"
          isSelf={false}
          onRetryAll={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });
    expect(
      renderer!.root
        .findAllByType(AppButton)
        .filter((button) => button.props.label === 'delivery.resend'),
    ).toHaveLength(0);
    act(() => renderer!.unmount());
  });
});

describe('DeliveryCopyTab', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('stretches the avatar button across the fixed tab so its content is centered', () => {
    const copy: DeliveryCopy = {
      recipient: 'recipient-pubkey',
      self: false,
      relays: [{ url: 'wss://relay.example', status: 'ok' }],
    };

    act(() => {
      renderer = create(
        <DeliveryCopyTab
          accountPubkey="account-pubkey"
          copy={copy}
          selected
          onSelect={jest.fn()}
        />,
      );
    });

    const tabButton = renderer!.root
      .findAllByType(AppButton)
      .find((button) => button.props.accessibilityRole === 'tab');
    expect(tabButton?.props.fullWidth).toBe(true);
    expect(tabButton?.props.compact).toBe(true);
    expect(tabButton?.props.compactInset).toBe(spacing.sm);
    expect(tabButton?.props.compactAxis).toBeUndefined();
    expect(tabButton?.props.corner).toBe('lg');
    expect(tabButton?.props.selected).toBe(true);
    expect(renderer!.root.findByType(Avatar).props.size).toBe(uiDensity.contactAvatarSize);
    const statusBadge = renderer!.root.findAll((node) => {
      const style = StyleSheet.flatten(node.props.style);
      return (
        style?.position === 'absolute' &&
        style.pointerEvents === 'none' &&
        style.width === uiDensity.countBadge.sm.size
      );
    })[0];
    const statusStyle = StyleSheet.flatten(statusBadge.props.style);
    expect(statusStyle.end).toBe(statusStyle.bottom);
    expect(statusStyle.end).toBe(uiDensity.messageDeliveryStatusInset);
  });

  it('uses the dedicated self label for the account copy', () => {
    const copy: DeliveryCopy = {
      recipient: 'account-pubkey',
      self: true,
      relays: [{ url: 'wss://relay.example', status: 'ok' }],
    };

    act(() => {
      renderer = create(
        <DeliveryCopyTab
          accountPubkey="account-pubkey"
          copy={copy}
          selected={false}
          onSelect={jest.fn()}
        />,
      );
    });

    const tabButton = renderer!.root
      .findAllByType(AppButton)
      .find((button) => button.props.accessibilityRole === 'tab');
    expect(tabButton?.props.accessibilityLabel).toBe('delivery.self');
  });
});

describe('DeliveryCopyTabs', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('extends avatar tabs through sheet gutters without edge masks', () => {
    const copies: DeliveryCopy[] = [
      { recipient: 'first', self: false, relays: [] },
      { recipient: 'second', self: false, relays: [] },
      { recipient: 'third', self: false, relays: [] },
    ];
    act(() => {
      renderer = create(
        <DeliveryCopyTabs
          accountPubkey="account-pubkey"
          copies={copies}
          selectedRecipient="first"
          onSelect={jest.fn()}
        />,
      );
    });

    const scroll = renderer!.root.findByType(ScrollView);
    expect(StyleSheet.flatten(scroll.props.contentContainerStyle).paddingHorizontal).toBe(
      spacing.lg,
    );
    expect(
      renderer!.root.findAll(
        (node) => StyleSheet.flatten(node.props.style)?.marginHorizontal === -spacing.lg,
      ),
    ).not.toHaveLength(0);
    expect(renderer!.root.findAllByType(EdgeFade)).toHaveLength(0);
  });

  it('renders the account copy after every recipient tab', () => {
    const accountCopy: DeliveryCopy = {
      recipient: 'account-pubkey',
      self: false,
      relays: [],
    };
    const recipient: DeliveryCopy = {
      recipient: 'recipient-pubkey',
      self: false,
      relays: [],
    };
    act(() => {
      renderer = create(
        <DeliveryCopyTabs
          accountPubkey="account-pubkey"
          copies={[accountCopy, recipient]}
          selectedRecipient="recipient-pubkey"
          onSelect={jest.fn()}
        />,
      );
    });

    expect(
      renderer!.root.findAllByType(DeliveryCopyTab).map((tab) => tab.props.copy.recipient),
    ).toEqual(['recipient-pubkey', 'account-pubkey']);
  });
});

describe('orderDeliveryCopies', () => {
  it('keeps recipient order stable and moves the self copy last', () => {
    const self: DeliveryCopy = { recipient: 'self', self: true, relays: [] };
    const first: DeliveryCopy = { recipient: 'first', self: false, relays: [] };
    const second: DeliveryCopy = { recipient: 'second', self: false, relays: [] };

    expect(orderDeliveryCopies([self, first, second], 'self')).toEqual([first, second, self]);
  });

  it('uses recipient identity even when a stale self flag is wrong', () => {
    const accountCopy: DeliveryCopy = {
      recipient: 'account-pubkey',
      self: false,
      relays: [],
    };
    const recipient: DeliveryCopy = {
      recipient: 'recipient-pubkey',
      self: true,
      relays: [],
    };

    expect(orderDeliveryCopies([accountCopy, recipient], 'account-pubkey')).toEqual([
      recipient,
      accountCopy,
    ]);
  });
});

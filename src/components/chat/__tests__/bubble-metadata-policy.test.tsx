import { dateTimePreferences } from '@/services/preferences/date-time-state';
import Check from 'lucide-react-native/icons/check';
import Timer from 'lucide-react-native/icons/timer';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { PixelRatio, StyleSheet, View } from 'react-native';
import { AppText } from '@/components/common/AppText';
import { createThemePalettes, type ThemeColors } from '@/theme/palette';
import { MessageDeliveryStatus } from '../MessageDeliveryStatus';

import { BubbleBody } from '../BubbleBody';
import { DeferredRemoteContent } from '../DeferredRemoteContent';
import { MentionCard } from '../MentionCard';
import { EventReferenceCard } from '../EventReferenceCard';
import { AttachmentAudio } from '../AttachmentAudio';
import { AttachmentFile } from '../AttachmentFile';
import { AttachmentImage } from '../AttachmentImage';
import { AttachmentVideo } from '../AttachmentVideo';
import { CustomEmojiImage } from '@/components/emoji/CustomEmojiImage';
import { MessageMetaOverlay } from '../MessageMetaOverlay';
import { QuotedReply } from '../QuotedReply';
import { BUBBLE_PADDING_HORIZONTAL } from '../bubble-layout';

jest.mock('lucide-react-native/icons/check', () => ({ __esModule: true, default: () => null }));
jest.mock('lucide-react-native/icons/timer', () => ({ __esModule: true, default: () => null }));
jest.mock('../AttachmentAudio', () => ({ AttachmentAudio: () => null }));
jest.mock('../AttachmentFile', () => ({ AttachmentFile: () => null }));
jest.mock('../AttachmentImage', () => ({ AttachmentImage: () => null }));
jest.mock('../AttachmentVideo', () => ({ AttachmentVideo: () => null }));
jest.mock('../embedded-media', () => ({ EmbeddedMediaBlock: () => null }));
jest.mock('../open-message-url', () => ({ openMessageUrl: jest.fn() }));
jest.mock('../EventReferenceCard', () => ({ EventReferenceCard: () => null }));
jest.mock('../InvoiceBubble', () => ({ InvoiceBubble: () => null }));
jest.mock('../MentionCard', () => ({ MentionCard: () => null }));
jest.mock('../MentionText', () => ({ MentionText: () => null }));
jest.mock('../QuotedReply', () => ({ QuotedReply: () => null }));
jest.mock('../MessageDeliveryStatus', () => ({ MessageDeliveryStatus: () => null }));
jest.mock('../MessageMetaOverlay', () => ({ MessageMetaOverlay: () => null }));
jest.mock('@/components/emoji/CustomEmojiImage', () => ({ CustomEmojiImage: () => null }));
jest.mock('@/components/common/AppText', () => ({
  AppText: (props: object) => jest.requireActual('react').createElement('mock-text', props),
}));
jest.mock('@/components/common/AppButton', () => ({ AppButton: () => null }));
jest.mock('@/platform', () => ({
  platform: { localization: { preferredLanguageTag: () => 'en-US' } },
}));

beforeEach(() => {
  act(() => dateTimePreferences.setState({ timeFormat: '24h', systemLocale: 'en-US' }));
});
jest.mock('@/stores/delivery-status.store', () => ({ useDelivery: () => null }));
let mockRTL = false;
jest.mock('@/i18n/direction', () => ({ useIsRTL: () => mockRTL }));
jest.mock('@/hooks/use-cached-images', () => ({
  useCachedImages: () => [{ uri: null, checked: false, failed: false }],
}));
jest.mock('@/lib/chat/message-presentation', () => ({ prepareMessagePresentation: jest.fn() }));
let mockColors: ThemeColors | undefined;
jest.mock('@/theme', () => ({
  ...jest.requireActual('@/theme'),
  useThemeColors: () => mockColors ?? {},
}));
jest.mock('@/stores/theme.store', () => ({ useThemeStore: () => 'light' }));

function textBubbleSurface(renderer: ReactTestRenderer) {
  return renderer.root
    .findAllByType(View)
    .find(
      (node) =>
        StyleSheet.flatten(node.props.style)?.paddingHorizontal === BUBBLE_PADDING_HORIZONTAL,
    )!;
}

it.each(['profile', 'event', 'mixed-event'])(
  'never replaces %s metadata with a download gate',
  (type) => {
    const eventBlock = { type: 'event', reference: { bech32: 'note-test', relays: [] } };
    const blocks =
      type === 'mixed-event'
        ? [eventBlock, { type: 'text', segments: [{ type: 'text', value: 'Text' }] }]
        : [eventBlock];
    const presentation = {
      cardPubkey: type === 'profile' ? 'a'.repeat(64) : null,
      customEmojiMap: new Map(),
      embeddedMedia: new Map(),
      contentBlocksWithMedia: blocks,
      contentBlocksWithoutMedia: blocks,
    };
    let renderer!: ReactTestRenderer;
    const render = (mode: 'hold' | 'request' | 'auto') => (
      <BubbleBody
        content=""
        isSelf={false}
        createdAt={0}
        hideMeta
        remoteContentMode={mode}
        presentation={presentation as never}
      />
    );
    act(() => {
      renderer = create(render('hold'));
    });
    const component = type === 'profile' ? MentionCard : EventReferenceCard;
    const card = renderer.root.findByType(component);
    expect(card.props.loadRemote).toBe(false);
    for (const mode of ['request', 'auto', 'request'] as const) {
      act(() => {
        renderer.update(render(mode));
      });
      expect(renderer.root.findByType(component)).toBe(card);
      expect(card.props.loadRemote).toBe(true);
      expect(renderer.root.findAllByType(DeferredRemoteContent)).toHaveLength(0);
      if (type !== 'profile') expect(card.props.downloadMode).toBe(mode);
    }
    act(() => renderer.unmount());
  },
);

it.each([
  ['light', 'blue'],
  ['dark', 'blue'],
  ['light', '#FFFF00'],
  ['dark', '#FFFF00'],
] as const)('uses the shared metadata foreground for %s/%s own messages', (scheme, accent) => {
  const c = createThemePalettes(
    accent === '#FFFF00' ? { light: { color: accent, foreground: 'black' } } : accent,
  )[scheme];
  mockColors = c;
  const presentation = {
    segments: [{ type: 'text', value: 'Hello' }],
    cardPubkey: null,
    customEmojiMap: new Map(),
    embeddedMedia: new Map(),
    contentBlocksWithMedia: [],
    contentBlocksWithoutMedia: [],
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <BubbleBody
        content="Hello"
        isSelf
        createdAt={0}
        persistedDelivery={{ status: 'sent' } as never}
        presentation={presentation as never}
      />,
    );
  });
  const time = renderer.root
    .findAllByType(AppText)
    .find(
      (node) =>
        typeof node.props.children === 'string' && /^\d{2}:\d{2}$/.test(node.props.children),
    );
  expect(time).toBeDefined();
  expect(StyleSheet.flatten(time!.props.style).color).toBe(c.accentForegroundMuted);
  expect(renderer.root.findByType(MessageDeliveryStatus).props.color).toBe(c.accentForegroundMuted);
  act(() => renderer.unmount());
  mockColors = undefined;
});

it.each([
  [
    'on its own line',
    [
      { text: 'A message near the width limit', width: 236.2 },
      { text: '\u2007', width: 42 },
    ],
    true,
  ],
  [
    'beside the last line of text',
    [
      { text: 'A message near the width', width: 220 },
      { text: 'limit\u2007', width: 236.2 },
    ],
    false,
  ],
] as const)(
  'reveals a wrapped plain bubble at its settled width with the timestamp %s',
  (_placement, lines, fits) => {
    const presentation = {
      segments: [{ type: 'text', value: 'A message near the width limit' }],
      customEmojiMap: new Map(),
      embeddedMedia: new Map(),
    };
    let renderer!: ReactTestRenderer;
    const text = () =>
      renderer.root.findAllByType(AppText).find((node) => node.props.variant === 'message')!;
    const width = () => StyleSheet.flatten(text().parent?.props.style)?.width;
    const opacity = () => StyleSheet.flatten(textBubbleSurface(renderer).props.style)?.opacity;
    act(() => {
      renderer = create(
        <BubbleBody
          content="A message near the width limit"
          isSelf
          createdAt={0}
          presentation={presentation as never}
          layout={{ quoteMaxWidth: 300, attachmentMaxWidth: 300 }}
        />,
      );
    });
    const report = (...lines: { width: number; text: string }[]) => {
      act(() => {
        text().props.onTextLayout({ nativeEvent: { lines } });
      });
    };
    const reportNaturalLayout = text().props.onTextLayout;
    expect(opacity()).toBe(0);
    expect(width()).toBeUndefined();
    report(...lines);
    expect(opacity()).toBe(0);
    expect(width()).toBe(238);
    act(() => {
      reportNaturalLayout({ nativeEvent: { lines } });
    });
    expect(opacity()).toBe(0);
    if (fits) report(...lines);
    else report(...lines, { text: '\u2007', width: 42 });
    expect(opacity()).toBeUndefined();
    expect(width()).toBe(fits ? 238 : undefined);
    expect(text().props.onTextLayout).toBeUndefined();
    act(() => renderer.unmount());
  },
);

it('reuses only a matching verified native layout when a plain message remounts', () => {
  const presentation = {
    segments: [{ type: 'text', value: 'Wrapped message' }],
    customEmojiMap: new Map(),
    embeddedMedia: new Map(),
  };
  const mount = (width: number | null = 300, self = true, model = presentation) => {
    let renderer!: ReactTestRenderer;
    const render = (pane: number | null) => (
      <BubbleBody
        content="Wrapped message"
        isSelf={self}
        createdAt={0}
        presentation={model as never}
        layout={pane === null ? undefined : { quoteMaxWidth: pane, attachmentMaxWidth: pane }}
      />
    );
    act(() => {
      renderer = create(render(width));
    });
    const text = () =>
      renderer.root.findAllByType(AppText).find((node) => node.props.variant === 'message')!;
    return {
      layout: (pane: number) => act(() => renderer.update(render(pane))),
      onTextLayout: () => text().props.onTextLayout,
      pending: () => textBubbleSurface(renderer).props['aria-hidden'],
      width: () => StyleSheet.flatten(text().parent?.props.style)?.width,
      measure: () =>
        act(() => {
          text().props.onTextLayout({ nativeEvent: { lines: [{ width: 190 }, { width: 55 }] } });
        }),
      unmount: () => act(() => renderer.unmount()),
    };
  };
  const partial = mount();
  partial.measure();
  partial.unmount();
  const initial = mount();
  expect(initial.pending()).toBe(true);
  initial.measure();
  initial.measure();
  initial.unmount();
  const back = mount();
  expect(back.pending()).toBeUndefined();
  expect(back.width()).toBe(191);
  expect(back.onTextLayout()).toBeUndefined();
  back.unmount();

  // A split pane may report its width only after the message rows mount.
  const delayed = mount(null);
  expect(delayed.pending()).toBe(true);
  delayed.layout(300);
  expect(delayed.pending()).toBeUndefined();
  expect(delayed.width()).toBe(191);
  expect(delayed.onTextLayout()).toBeUndefined();
  delayed.layout(250);
  expect(delayed.pending()).toBeUndefined();
  expect(delayed.width()).toBeUndefined();
  delayed.unmount();

  for (const next of [mount(250), mount(300, false), mount(300, true, { ...presentation })]) {
    expect(next.pending()).toBe(true);
    next.unmount();
  }
  const scale = jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1.85);
  try {
    const resized = mount();
    expect(resized.pending()).toBe(true);
    resized.unmount();
  } finally {
    scale.mockRestore();
  }

  // If verification is too slow, keep the measured natural layout, never
  // the unverified narrower candidate, when opening the conversation again.
  jest.useFakeTimers();
  try {
    const slow = mount(310);
    slow.measure();
    expect(slow.width()).toBe(191);
    act(() => {
      jest.advanceTimersByTime(150);
    });
    expect(slow.width()).toBeUndefined();
    slow.unmount();
    const reopened = mount(310);
    expect(reopened.pending()).toBeUndefined();
    expect(reopened.width()).toBeUndefined();
    expect(reopened.onTextLayout()).toBeUndefined();
    reopened.unmount();
  } finally {
    jest.useRealTimers();
  }
});

it.each(['single-line layout', 'missing text layout', 'missing viewport layout'])(
  'reveals the natural width after %s',
  (scenario) => {
    jest.useFakeTimers();
    const presentation = {
      segments: [{ type: 'text', value: 'Hello' }],
      customEmojiMap: new Map(),
      embeddedMedia: new Map(),
    };
    const render = (layout?: { quoteMaxWidth: number; attachmentMaxWidth: number }) => (
      <BubbleBody
        content="Hello"
        createdAt={0}
        isSelf
        layout={layout}
        presentation={presentation as never}
      />
    );
    let renderer!: ReactTestRenderer;
    try {
      act(() => {
        renderer = create(render());
      });
      const text = () =>
        renderer.root.findAllByType(AppText).find((node) => node.props.variant === 'message')!;
      const pending = () => textBubbleSurface(renderer).props['aria-hidden'];
      const resize = (width: number) => {
        act(() => {
          renderer.update(render({ quoteMaxWidth: width, attachmentMaxWidth: width }));
        });
      };
      expect(pending()).toBe(true);
      act(() => {
        jest.advanceTimersByTime(100);
      });
      if (scenario !== 'missing viewport layout') resize(300);
      const reportLayout = text().props.onTextLayout;
      if (scenario === 'single-line layout') {
        act(() => {
          reportLayout({ nativeEvent: { lines: [{ width: 70, text: 'Hello\u2007' }] } });
        });
      } else {
        act(() => {
          jest.advanceTimersByTime(50);
        });
      }
      expect(pending()).toBeUndefined();
      act(() => {
        reportLayout?.({ nativeEvent: { lines: [{ width: 50 }, { width: 42 }] } });
      });
      expect(StyleSheet.flatten(text().parent?.props.style)?.width).toBeUndefined();
      resize(299);
      expect(pending()).toBeUndefined();
      expect(StyleSheet.flatten(textBubbleSurface(renderer).props.style)?.opacity).toBeUndefined();
      if (scenario === 'single-line layout') {
        const resizedLayout = text().props.onTextLayout;
        act(() => {
          resizedLayout({ nativeEvent: { lines: [{ width: 50 }, { width: 42 }] } });
        });
        expect(pending()).toBeUndefined();
        expect(StyleSheet.flatten(text().parent?.props.style)?.width).toBe(51);
        act(() => {
          jest.advanceTimersByTime(150);
        });
        expect(pending()).toBeUndefined();
        expect(StyleSheet.flatten(text().parent?.props.style)?.width).toBeUndefined();
      } else {
        expect(text().props.onTextLayout).toBeUndefined();
        expect(StyleSheet.flatten(text().parent?.props.style)?.width).toBeUndefined();
      }
    } finally {
      if (renderer) act(() => renderer.unmount());
      jest.useRealTimers();
    }
  },
);

it.each([
  ['en-US', /^\d{1,2}:\d{2} [AP]M$/],
  ['en-GB', /^\d{1,2}:\d{2} [ap]m$/],
] as const)(
  'updates a mounted bubble clock and whitespace reservation (locale: %s)',
  (systemLocale, clockPattern) => {
    dateTimePreferences.setState({ systemLocale });
    const presentation = {
      segments: [{ type: 'text', value: 'A message that ends near its time' }],
      cardPubkey: null,
      customEmojiMap: new Map(),
      embeddedMedia: new Map(),
      contentBlocksWithMedia: null,
      contentBlocksWithoutMedia: null,
    };
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <BubbleBody
          content="A message that ends near its time"
          isSelf
          createdAt={0}
          presentation={presentation as never}
        />,
      );
    });
    const clocks = () =>
      renderer.root
        .findAllByType(AppText)
        .map((node) => node.props.children)
        .filter((value) => typeof value === 'string' && /\d+:\d+/.test(value));
    const spacers = () =>
      renderer.root
        .findAll(
          (node) =>
            typeof node.props.children === 'string' &&
            /^\u200b[\u00a0\u2003\u2007\u2008\u202f\u2060]+$/.test(node.props.children),
        )
        .map((node) => node.props.children as string);
    expect(clocks()).toHaveLength(1);
    expect(clocks()[0]).toMatch(/^\d{2}:\d{2}$/);
    const originalWidth = spacers()[0].length;
    act(() => dateTimePreferences.setState({ timeFormat: '12h' }));
    expect(clocks()[0]).toMatch(clockPattern);
    expect(spacers()[0].length).toBeGreaterThan(originalWidth);
    act(() => dateTimePreferences.setState({ timeFormat: '24h' }));
    expect(spacers()[0].length).toBe(originalWidth);
    act(() => renderer.unmount());
  },
);

it.each([
  'signing',
  'queued',
  'sending',
  'awaiting_ack',
  'partial',
  'failed',
  'sent',
  null,
] as const)('uses a single metadata icon for an own disappearing message in phase %s', (phase) => {
  const presentation = {
    segments: [{ type: 'text', value: 'Hello' }],
    customEmojiMap: new Map(),
    embeddedMedia: new Map(),
  };
  const persistedDelivery = phase === null ? null : { rumorId: 'message', phase, copies: [] };
  const render = (disappearing: boolean) => (
    <BubbleBody
      content="Hello"
      isSelf
      createdAt={0}
      persistedDelivery={persistedDelivery}
      presentation={{ ...presentation, disappearing } as never}
    />
  );
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(render(false));
  });
  try {
    const spacer = () =>
      renderer.root
        .findAll(
          (node) =>
            typeof node.props.children === 'string' &&
            node.props.children.startsWith('\u200b\u2007'),
        )
        .at(0)?.props.children;
    const ordinarySpacer = spacer();
    expect(ordinarySpacer).toBeDefined();
    expect(renderer.root.findAllByType(Timer)).toHaveLength(0);

    act(() => renderer.update(render(true)));
    const replacesCheck = phase === null || phase === 'sent';
    expect(renderer.root.findAllByType(Timer)).toHaveLength(replacesCheck ? 1 : 0);
    expect(renderer.root.findAllByType(Check)).toHaveLength(0);
    expect(renderer.root.findAllByType(MessageDeliveryStatus)).toHaveLength(replacesCheck ? 0 : 1);
    expect(spacer()).toBe(ordinarySpacer);
  } finally {
    act(() => renderer.unmount());
  }
});

describe.each(['light', 'dark'] as const)('%s quoted message layout', (scheme) => {
  it.each(
    [false, true].flatMap((isSelf) =>
      [false, true].flatMap((rtl) =>
        (['custom-emoji', 'unicode-emoji', 'image', 'video', 'audio', 'file'] as const).map(
          (kind) => ({ isSelf, rtl, kind }),
        ),
      ),
    ),
  )(
    'keeps $kind content and metadata together (own: $isSelf, RTL: $rtl)',
    ({ isSelf, rtl, kind }) => {
      mockColors = createThemePalettes('blue')[scheme];
      mockRTL = rtl;
      const presentation = {
        segments: [],
        customEmojiMap: new Map(),
        embeddedMedia: new Map(),
        shortEmoji: kind === 'unicode-emoji' ? { emojis: ['😀'] } : null,
        shortCustomEmojis:
          kind === 'custom-emoji'
            ? [{ shortcode: 'cat', url: 'https://example.com/cat.gif' }]
            : null,
      };
      const attachmentComponent = {
        'custom-emoji': null,
        'unicode-emoji': null,
        image: AttachmentImage,
        video: AttachmentVideo,
        audio: AttachmentAudio,
        file: AttachmentFile,
      }[kind];
      const attachment = attachmentComponent
        ? {
            url: 'https://example.com/file',
            mime: kind === 'file' ? undefined : `${kind}/test`,
            cipherSha256Hex: '',
            decryptionKeyHex: '',
            decryptionNonceHex: '',
          }
        : undefined;
      let renderer!: ReactTestRenderer;
      const render = (quoted: boolean, hideMeta = false) => (
        <BubbleBody
          content=""
          isSelf={isSelf}
          createdAt={0}
          hideMeta={hideMeta}
          attachment={attachment}
          presentation={presentation as never}
          layout={{ quoteMaxWidth: 200, attachmentMaxWidth: 180 }}
          replyTo={
            quoted
              ? {
                  senderPubkey: 'sender',
                  senderDisplayName: 'Cody',
                  contentPreview:
                    'A long quoted message that is much wider than the reply artwork. '.repeat(8),
                }
              : undefined
          }
        />
      );
      try {
        act(() => {
          renderer = create(render(false));
        });
        for (const quoted of [false, true]) {
          act(() => renderer.update(render(quoted)));
          expect(renderer.root.findAllByType(QuotedReply)).toHaveLength(quoted ? 1 : 0);
          if (quoted) {
            expect(
              StyleSheet.flatten(renderer.root.findByType(QuotedReply).props.style),
            ).toMatchObject({
              maxWidth: 200,
              alignSelf: isSelf ? 'flex-end' : 'flex-start',
            });
          }
          const content = attachmentComponent
            ? renderer.root.findByType(attachmentComponent)
            : kind === 'custom-emoji'
              ? renderer.root.findByType(CustomEmojiImage)
              : renderer.root.findAllByType(AppText).find((node) => node.props.children === '😀')!;
          if (attachmentComponent) expect(content.props.maxWidth).toBe(180);
          // Locate the content-sized anchor rather than the quote-sized outer stack.
          let anchor = content.parent;
          while (
            anchor &&
            !(
              anchor.type === View &&
              StyleSheet.flatten(anchor.props.style)?.alignSelf &&
              (attachmentComponent || anchor.findAllByType(MessageMetaOverlay).length === 1)
            )
          ) {
            anchor = anchor.parent;
          }
          expect(anchor).not.toBeNull();
          expect(StyleSheet.flatten(anchor!.props.style).alignSelf).toBe(
            isSelf ? 'flex-end' : 'flex-start',
          );
          expect(anchor!.findAllByType(QuotedReply)).toHaveLength(0);
          if (!attachmentComponent) {
            const capsule = anchor!.findByType(MessageMetaOverlay);
            expect(capsule.props.placement).toBe(kind === 'unicode-emoji' ? 'below' : 'overlay');
          } else if (kind === 'image' || kind === 'video') {
            expect(content.props.overlay.type).toBe(MessageMetaOverlay);
          } else {
            expect(content.props.metaSlot).toBeDefined();
          }
        }
        act(() => renderer.update(render(true, true)));
        expect(renderer.root.findAllByType(MessageMetaOverlay)).toHaveLength(0);
      } finally {
        act(() => renderer?.unmount());
        mockColors = undefined;
        mockRTL = false;
      }
    },
  );
});

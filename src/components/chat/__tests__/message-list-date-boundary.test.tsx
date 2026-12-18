import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FlatList, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { createRef, type ComponentProps } from 'react';

import { MESSAGES_PAGE_SIZE } from '@/hooks/use-messages';
import { MessageList, type MessageListHandle } from '../MessageList';
import { prepareMessagePresentation } from '@/lib/chat/message-presentation';
import { MessageBubble } from '../MessageBubble';
import { RemovingMessageRow } from '../RemovingMessageRow';
import { PendingAttachmentBubble } from '../PendingAttachmentBubble';
import { DatePill, DateSeparator } from '../message-date-separator';
import { MessageLayoutViewport } from '../message-row-layout';
import { MessageListCell } from '../MessageListCell';
import { typography, uiDensity } from '@/theme';
import { BUBBLE_GAP, BUBBLE_GROUP_GAP, BUBBLE_PADDING_VERTICAL } from '../bubble-layout';
import { IconButton } from '@/components/common/IconButton';
import { overlayPresentation } from '@/services/presentation/overlays';

let mockAppState = 'active';
const mockAppStateListeners = new Set<(state: string) => void>();
jest.mock('@/platform', () => ({
  platform: {
    appState: {
      currentState: () => mockAppState,
      addChangeListener: (listener: (state: string) => void) => {
        mockAppStateListeners.add(listener);
        return () => mockAppStateListeners.delete(listener);
      },
    },
    notifications: {
      shouldNotifyNow: () => mockAppState !== 'active',
      addUserReturnedListener: () => () => {},
    },
  },
}));

let mockPreference = 'light';
let mockReducedMotion = false;
function MockTimelineTouchView({
  children,
}: {
  children: React.ReactNode;
  onTouchCancelled: () => void;
}) {
  return <View>{children}</View>;
}
let mockHasTimelineTouchView = false;
jest.mock('@/platform/timeline-touch-view', () => ({
  getTimelineTouchView: () => (mockHasTimelineTouchView ? MockTimelineTouchView : null),
}));
const mockClipReaction = jest.fn();
const mockRemovalCompletion = jest.fn();
const mockSendTiming = jest.fn();
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (callback: (...args: unknown[]) => void, ...args: unknown[]) => callback(...args),
  scheduleOnUI: (callback: () => void) => callback(),
}));
jest.mock('@/lib/platform', () => ({
  ...jest.requireActual('@/lib/platform'),
  IS_ELECTRON: true,
}));

jest.mock('lucide-react-native/icons/chevron-down', () => () => null);
jest.mock('lucide-react-native/icons/chevron-up', () => () => null);
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/theme/motion', () => ({
  manipulationTiming: { duration: 200 },
  messageRemovalTiming: { duration: 150 },
  messageSendTiming: { duration: 150, reduceMotion: 'system' },
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: jest.requireActual('react-native').View,
    ScrollView: jest.requireActual('react-native').ScrollView,
  },
  useAnimatedProps: (callback: () => unknown) => callback(),
  Easing: {
    bezier: () => (value: number) => value,
    in: (easing: unknown) => easing,
    out: (easing: unknown) => easing,
    quad: jest.fn(),
  },
  runOnJS: (callback: unknown) => callback,
  useAnimatedStyle: (callback: () => unknown) => {
    // Keep unchanged handles stable, as Reanimated does across parent renders.
    const style = callback();
    return jest.requireActual('react').useMemo(() => style, [JSON.stringify(style)]);
  },
  useAnimatedReaction: (prepare: unknown, react: unknown) => mockClipReaction(prepare, react),
  useReducedMotion: () => mockReducedMotion,
  useSharedValue: (value: unknown) => {
    const { useRef } = jest.requireActual('react');
    return useRef({
      value,
      set(next: unknown) {
        this.value = next;
      },
    }).current;
  },
  withTiming: (
    value: unknown,
    config?: { duration?: number; reduceMotion?: string },
    complete?: (finished: boolean) => void,
  ) => {
    if (config?.reduceMotion === 'system' && complete) mockSendTiming(value, complete);
    else if (config?.duration === 150 && complete) mockRemovalCompletion(complete);
    return value;
  },
}));
const mockTranslate = (key: string) => key;
const mockEmptyMap = {};
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: mockTranslate }),
}));
jest.mock('@/i18n', () => ({ language: 'en', t: (key: string) => key }));
jest.mock('@/i18n/direction', () => ({
  useIsRTL: () => false,
  getLanguageDirection: () => 'ltr',
}));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: string; preference: string }) => unknown) =>
    selector({ accent: 'blue', preference: mockPreference }),
}));
jest.mock('@/hooks/use-messages', () => ({ MESSAGES_PAGE_SIZE: 60 }));
jest.mock('@/hooks/use-contacts', () => ({ useContactsMap: () => mockEmptyMap }));
jest.mock('@/hooks/use-profile', () => ({ useProfilesMap: () => mockEmptyMap }));
jest.mock('@/hooks/use-electron-history-pagination', () => ({
  useElectronHistoryPagination: jest.fn(),
}));
jest.mock('@/lib/perf/chat-open', () => ({ markChatMessageListMounted: jest.fn() }));
jest.mock('@/lib/chat/message-presentation', () => ({
  prepareMessagePresentation: jest.fn(() => ({ attachment: null })),
}));
jest.mock('@/components/common/FrostedBackdrop', () => ({ FrostedBackdrop: () => null }));
jest.mock('@/components/common/IconButton', () => ({ IconButton: () => null }));
jest.mock('../MessageBubble', () => ({ MessageBubble: () => null }));
jest.mock('../PendingAttachmentBubble', () => ({ PendingAttachmentBubble: () => null }));
jest.mock('../GroupSystemMessage', () => ({ GroupSystemMessage: () => null }));

function visibleScrollButtons(list: ReactTestRenderer) {
  return list.root.findAllByType(IconButton).filter((button) => {
    let parent = button.parent;
    while (parent) {
      if (parent.props.accessibilityElementsHidden) return false;
      parent = parent.parent;
    }
    return true;
  });
}

type Props = ComponentProps<typeof MessageList>;
const createdAt = Math.floor(new Date(2026, 8, 2, 8).getTime() / 1000);
const message: Props['messages'][number] = {
  deleted: false,
  disappearAfterSeconds: null,
  expiresAt: null,
  accountPubkey: 'self',
  id: 'first-message',
  conversationKey: 'peer',
  senderPubkey: 'self',
  createdAt,
  orderAt: createdAt * 1000,
  kind: 1,
  content: 'Hello',
  tags: [],
  replyToId: null,
  subject: null,
  deliveryStatus: null,
  deliveryError: null,
  sourceRelays: null,
  rumor: {
    id: 'first-message',
    pubkey: 'self',
    created_at: createdAt,
    kind: 1,
    content: 'Hello',
    tags: [],
  },
};

function props(overrides: Partial<Props> = {}): Props {
  return {
    messages: [message],
    pendingAttachments: [],
    pendingTailVersion: 0,
    pendingFailureVersion: 0,
    accountPubkey: 'self',
    conversationKey: 'peer',
    remoteContentMode: 'auto',
    reactionsByMessageId: {},
    presentationsByMessageId: {},
    bubbleRenderItemsById: {},
    deliveriesByMessageId: {},
    referencedById: {},
    onLoadOlder: jest.fn(),
    onLoadNewer: jest.fn(),
    hasMore: false,
    loadingOlder: false,
    loadingNewer: false,
    hasMoreNewer: false,
    oldestBoundary: null,
    tailJumpVersion: 0,
    anchored: false,
    windowLoaded: true,
    onFocusAnchor: jest.fn(),
    onJumpToTail: jest.fn(),
    onLongPress: jest.fn(),
    onLongPressPending: jest.fn(),
    onTapReaction: jest.fn(),
    onRetryPending: jest.fn(),
    onStopPending: jest.fn(),
    onCancelPending: jest.fn(),
    bottomInset: 0,
    topInset: 0,
    ...overrides,
  };
}

describe('MessageList boundaries and reply navigation', () => {
  let list: ReactTestRenderer;
  let row: ReactTestRenderer;

  afterEach(() => {
    act(() => {
      row?.unmount();
      list?.unmount();
    });
    mockPreference = 'light';
    mockReducedMotion = false;
    mockHasTimelineTouchView = false;
    jest.restoreAllMocks();
  });

  it('spreads native opening work across batches without replacing the timeline', () => {
    const initial = props({ messages: loadedHistory(20) });
    act(() => {
      list = create(<MessageList {...initial} opening />);
    });
    const timeline = list.root.findByType(FlatList);
    expect(list.root.findAllByType(MessageBubble)).toHaveLength(5);
    expect(timeline.props.maxToRenderPerBatch).toBe(5);
    act(() => {
      list.update(<MessageList {...initial} />);
    });
    expect(list.root.findByType(FlatList)).toBe(timeline);
    expect(timeline.props.maxToRenderPerBatch).toBe(MESSAGES_PAGE_SIZE);
  });

  function layoutTimedBubble(
    id: string,
    cell: { y: number; height: number },
    bubble = { y: 0, height: cell.height },
  ) {
    const body = list.root.findAllByType(MessageBubble).find((node) => node.props.rumorId === id)!;
    list.root.findByType(MessageLayoutViewport).props.onCellFrame(`m:${id}`, cell);
    body.props.onBodyFrame(id, bubble);
  }

  function scrollTimedList(offset: number, height = 600) {
    list.root.findByType(FlatList).props.onScroll({
      nativeEvent: {
        contentOffset: { y: offset },
        contentSize: { height: 30_000 },
        layoutMeasurement: { height },
      },
    });
  }

  it.each([
    ['self', BUBBLE_GAP],
    ['peer', BUBBLE_GROUP_GAP],
  ])('starts on the composer text line after a message from %s', (senderPubkey, topGap) => {
    const older = { ...message, senderPubkey };
    const entrance = { current: null as string | null };
    const sent = { ...message, id: 'sent', orderAt: message.orderAt + 1000 };
    const render = (messages: Props['messages']) => (
      <MessageList {...props({ messages, bottomInset: 64, composerSendEntrance: entrance })} />
    );
    mockSendTiming.mockClear();
    act(() => {
      list = create(render([older]));
    });
    entrance.current = sent.id;
    act(() => {
      list.update(render([older, sent]));
    });

    const sentViews = () =>
      list.root
        .findAllByType(MessageListCell)
        .find((node) => node.props.item.message.id === sent.id)!
        .findAllByType(View);
    const contentView = () =>
      sentViews().find((node) => StyleSheet.flatten(node.props.style)?.position === 'absolute')!;
    const measure = (height: number) => {
      contentView().props.onLayout({ nativeEvent: { layout: { height } } });
    };
    const tailSpacer = list.root.findByType(FlatList).props.ListHeaderComponent.props.style.height;
    expect(tailSpacer - 64 + uiDensity.composerPaddingTop).toBe(8);
    const revealView = () =>
      sentViews().find((node) => StyleSheet.flatten(node.props.style)?.height !== undefined)!;
    const { height: openingHeight } = StyleSheet.flatten(revealView().props.style);
    const [{ translateY }] = StyleSheet.flatten(contentView().props.style).transform;
    expect(openingHeight).toBe(0);
    expect(
      translateY -
        openingHeight +
        topGap +
        BUBBLE_PADDING_VERTICAL +
        typography.message.lineHeight / 2,
    ).toBe(8 + uiDensity.composerActionSize / 2);
    expect(entrance.current).toBeNull();
    expect(mockSendTiming).not.toHaveBeenCalled();

    act(() => {
      measure(86);
    });
    expect(mockSendTiming).toHaveBeenCalledTimes(1);
    expect(mockSendTiming).toHaveBeenCalledWith(86, expect.any(Function));

    act(() => {
      list.update(render([older, { ...sent, deliveryStatus: 'queued' }]));
    });
    expect(mockSendTiming).toHaveBeenCalledTimes(1);
    expect(StyleSheet.flatten(revealView().props.style)).toEqual({ height: 86 });
    expect(StyleSheet.flatten(contentView().props.style).transform).toEqual([{ translateY: 0 }]);

    act(() => {
      measure(112);
    });
    expect(mockSendTiming).toHaveBeenCalledTimes(2);
    expect(mockSendTiming).toHaveBeenLastCalledWith(112, expect.any(Function));

    act(() => {
      mockSendTiming.mock.calls[0][1](false);
    });
    expect(revealView().props.pointerEvents).toBe('none');
    act(() => {
      mockSendTiming.mock.calls[1][1](true);
    });
    expect(StyleSheet.flatten(revealView().props.style)).toEqual({ height: 'auto' });
    expect(
      sentViews().find((node) => StyleSheet.flatten(node.props.style)?.position === 'relative')
        ?.props.onLayout,
    ).toBeUndefined();
  });

  it('lets only the newest sending bubble extend below its row during rapid sends', () => {
    const entrance = { current: 'first-send' as string | null };
    const first = { ...message, id: 'first-send', orderAt: message.orderAt + 1000 };
    const second = { ...first, id: 'second-send', orderAt: first.orderAt + 1000 };
    const render = (messages: Props['messages']) => (
      <MessageList {...props({ messages, bottomInset: 64, composerSendEntrance: entrance })} />
    );
    act(() => {
      list = create(render([message, first]));
    });
    entrance.current = second.id;
    act(() => {
      list.update(render([message, first, second]));
    });

    const revealStyle = (id: string) =>
      list.root
        .findAllByType(MessageListCell)
        .find((node) => node.props.item.message.id === id)!
        .findAllByType(View)
        .map((node) => StyleSheet.flatten(node.props.style))
        .find((style) => style?.height === 0);
    expect(revealStyle(first.id)).toEqual({ height: 0, overflow: 'hidden' });
    expect(revealStyle(second.id)).toEqual({ height: 0 });
  });

  it('passes only the message and optional desktop bounds to its action handler', () => {
    const onLongPress = jest.fn();
    act(() => {
      list = create(<MessageList {...props({ onLongPress })} />);
    });
    renderOldestRow();
    const press = row.root.findByType(MessageBubble).props.onLongPress;
    const rect = { x: 1, y: 2, width: 80, height: 44, pointer: { x: 40, y: 30 } };
    press();
    press(rect);
    expect(onLongPress.mock.calls).toEqual([
      [message, undefined],
      [message, rect],
    ]);
  });

  it('offers actions for a failed upload without rendering a copy', () => {
    const onLongPressPending = jest.fn();
    const upload = {
      accountPubkey: 'self',
      conversationKey: 'peer',
      tempId: 'local-upload',
      localUri: 'local-file',
      mime: 'image/png',
      status: 'failed',
      messageOrderAt: 6,
    } as const;
    act(() => {
      list = create(
        <MessageList
          {...props({ messages: [], pendingAttachments: [upload], onLongPressPending })}
        />,
      );
    });
    renderOldestRow();
    row.root.findByType(PendingAttachmentBubble).props.onLongPress();
    expect(onLongPressPending).toHaveBeenCalledWith(upload, undefined);
  });

  it('observes a disappearing received row only once it is viewable in the foreground', () => {
    const visible = {
      ...message,
      id: 'timed-visible',
      senderPubkey: 'peer',
      disappearAfterSeconds: 30,
    };
    const offscreen = { ...visible, id: 'timed-offscreen', orderAt: visible.orderAt + 1 };
    const onSeen = jest.fn(async () => {});
    mockAppState = 'background';
    try {
      act(() => {
        list = create(
          <MessageList
            {...props({ messages: [visible, offscreen], onDisappearingMessagesVisible: onSeen })}
          />,
        );
      });
      const flatList = list.root.findByType(FlatList).props;
      const index = flatList.data[0].message.id === visible.id ? 0 : 1;
      const tokens = {
        viewableItems: [
          { index, item: flatList.data[index], key: `m:${visible.id}`, isViewable: true },
        ],
      };
      expect(onSeen).not.toHaveBeenCalled();
      act(() => {
        flatList.onLayout({ nativeEvent: { layout: { height: 600 } } });
        layoutTimedBubble(visible.id, { y: 100, height: 100 });
        flatList.onViewableItemsChanged(tokens);
      });
      expect(onSeen).not.toHaveBeenCalled();
      const closeOverlay = overlayPresentation.register();
      try {
        mockAppState = 'active';
        act(() => {
          for (const listener of mockAppStateListeners) listener('active');
        });
        expect(onSeen).not.toHaveBeenCalled();
      } finally {
        act(closeOverlay);
      }
      expect(onSeen).toHaveBeenCalledWith([visible.id], expect.any(Number));
      act(() => {
        flatList.onViewableItemsChanged(tokens);
      });
      expect(onSeen).toHaveBeenCalledTimes(1);
    } finally {
      mockAppState = 'active';
    }
  });

  it('starts immediately on a scroll crossing half the bubble while viewability tokens stay unchanged', () => {
    const timed = { ...message, senderPubkey: 'peer', disappearAfterSeconds: 30 };
    const onSeen = jest.fn(async () => {});
    act(() => {
      list = create(
        <MessageList {...props({ messages: [timed], onDisappearingMessagesVisible: onSeen })} />,
      );
    });
    const flatList = list.root.findByType(FlatList).props;
    expect(flatList.scrollEventThrottle).toBe(64);
    expect(flatList.viewabilityConfig).toEqual({ itemVisiblePercentThreshold: 1 });
    act(() => {
      scrollTimedList(0);
      layoutTimedBubble(timed.id, { y: 500, height: 250 }, { y: 30, height: 200 });
      flatList.onViewableItemsChanged({
        viewableItems: [
          { index: 0, item: flatList.data[0], key: `m:${timed.id}`, isViewable: true },
        ],
      });
    });
    expect(list.root.findByType(FlatList).props.scrollEventThrottle).toBe(16);
    // Bubble bounds in inverted coordinates are [530, 730].
    act(() => {
      scrollTimedList(29);
    });
    expect(onSeen).not.toHaveBeenCalled();
    act(() => {
      scrollTimedList(30);
    });
    expect(onSeen).toHaveBeenCalledWith([timed.id], expect.any(Number));
    expect(list.root.findByType(FlatList).props.scrollEventThrottle).toBe(64);
    act(() => {
      scrollTimedList(100);
    });
    expect(onSeen).toHaveBeenCalledTimes(1);
  });

  it('uses half the clipped viewport for a bubble taller than it, even without a 1% token', () => {
    const timed = { ...message, senderPubkey: 'peer', disappearAfterSeconds: 30 };
    const onSeen = jest.fn(async () => {});
    const live = {
      value: 200,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    const extra = {
      value: 30,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerOcclusionExtra']>;
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages: [timed],
            onDisappearingMessagesVisible: onSeen,
            composerInsets: { live, settled: live },
            topInset: 40,
            bottomInset: 50,
            composerOcclusionExtra: extra,
          })}
        />,
      );
    });
    act(() => {
      scrollTimedList(0);
      // Viewport is [80, 360]. The bubble starts at 221, leaving 139 visible.
      layoutTimedBubble(timed.id, { y: 221, height: 30_000 });
    });
    expect(onSeen).not.toHaveBeenCalled();
    act(() => {
      scrollTimedList(1);
    });
    expect(onSeen).toHaveBeenCalledWith([timed.id], expect.any(Number));
  });

  it('re-evaluates a stationary timed bubble as the live keyboard inset changes', () => {
    const timed = { ...message, senderPubkey: 'peer', disappearAfterSeconds: 30 };
    const onSeen = jest.fn(async () => {});
    const live = {
      value: 160,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages: [timed],
            onDisappearingMessagesVisible: onSeen,
            composerInsets: { live, settled: live },
            topInset: 40,
            bottomInset: 50,
          })}
        />,
      );
    });
    act(() => {
      scrollTimedList(0);
      layoutTimedBubble(timed.id, { y: 351, height: 100 });
    });
    expect(onSeen).not.toHaveBeenCalled();
    const [prepare, recheck] = mockClipReaction.mock.calls.at(-2)!;
    const before = prepare();
    live.value = 159;
    act(() => {
      recheck(prepare(), before);
    });
    expect(onSeen).toHaveBeenCalledWith([timed.id], expect.any(Number));
  });

  it('retries a failed first-view write with its original timestamp while the row stays visible', async () => {
    jest.useFakeTimers();
    const timed = { ...message, senderPubkey: 'peer', disappearAfterSeconds: 30 };
    const onSeen = jest
      .fn()
      .mockRejectedValueOnce(new Error('database busy'))
      .mockResolvedValue(undefined);
    try {
      act(() => {
        list = create(
          <MessageList {...props({ messages: [timed], onDisappearingMessagesVisible: onSeen })} />,
        );
      });
      const flatList = list.root.findByType(FlatList).props;
      await act(async () => {
        flatList.onLayout({ nativeEvent: { layout: { height: 600 } } });
        layoutTimedBubble(timed.id, { y: 100, height: 100 });
      });
      expect(onSeen).toHaveBeenCalledTimes(1);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(500);
      });
      expect(onSeen.mock.calls).toEqual([onSeen.mock.calls[0], onSeen.mock.calls[0]]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('records a second first sighting during backoff even after that row scrolls out', async () => {
    jest.useFakeTimers();
    const first = {
      ...message,
      id: 'first-timed',
      senderPubkey: 'peer',
      disappearAfterSeconds: 30,
    };
    const second = { ...first, id: 'second-timed', orderAt: first.orderAt + 1 };
    const onSeen = jest
      .fn()
      .mockRejectedValueOnce(new Error('database busy'))
      .mockResolvedValue(undefined);
    try {
      act(() => {
        list = create(
          <MessageList
            {...props({ messages: [first, second], onDisappearingMessagesVisible: onSeen })}
          />,
        );
      });
      const flatList = list.root.findByType(FlatList).props;
      const tokens = (id: string) => {
        const index = flatList.data[0].message.id === id ? 0 : 1;
        return {
          viewableItems: [{ index, item: flatList.data[index], key: `m:${id}`, isViewable: true }],
        };
      };
      const firstSeenAt = Date.now();
      await act(async () => {
        scrollTimedList(0);
        layoutTimedBubble(first.id, { y: 100, height: 100 });
        layoutTimedBubble(second.id, { y: 670, height: 100 });
        flatList.onViewableItemsChanged(tokens(first.id));
      });
      await act(async () => {
        await jest.advanceTimersByTimeAsync(100);
      });
      const secondSeenAt = Date.now();
      await act(async () => {
        scrollTimedList(150);
        flatList.onViewableItemsChanged(tokens(second.id));
        scrollTimedList(800);
        flatList.onViewableItemsChanged({ viewableItems: [] });
      });
      expect(onSeen.mock.calls).toEqual([[[first.id], firstSeenAt]]);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(400);
      });
      expect(onSeen.mock.calls).toEqual([
        [[first.id], firstSeenAt],
        [[first.id], firstSeenAt],
        [[second.id], secondSeenAt],
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  it.each([false, true])(
    'retains only visible deleted rows when reduced motion is %s',
    (reducedMotion) => {
      mockReducedMotion = reducedMotion;
      const second = { ...message, id: 'second', orderAt: message.orderAt + 1 };
      const offscreen = { ...message, id: 'offscreen', orderAt: message.orderAt - 1 };
      const initial = props({ messages: [offscreen, message, second] });
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      const flatList = () => list.root.findByType(FlatList).props;
      act(() => {
        flatList().onViewableItemsChanged({
          viewableItems: [0, 1].map((index) => ({
            item: flatList().data[index],
            key: `m:${flatList().data[index].message.id}`,
            isViewable: true,
            index,
          })),
        });
      });
      const deleted = {
        ...initial,
        messages: [],
        deletedMessageIds: new Set([offscreen.id, message.id, second.id]),
      };

      act(() => {
        list.update(<MessageList {...deleted} deferRemovalAnimations />);
      });
      expect(flatList().data.length).toBe(reducedMotion ? 0 : 2);
      if (reducedMotion) return;
      expect(flatList().data[0].message.id).toBe(second.id);
      expect(flatList().data[1].message.id).toBe(message.id);
      expect(flatList().renderItem({ item: flatList().data[0], index: 0 }).props.play).toBe(false);

      act(() => {
        list.update(<MessageList {...deleted} />);
      });
      const firstExit = flatList().renderItem({ item: flatList().data[0], index: 0 });
      const secondExit = flatList().renderItem({ item: flatList().data[1], index: 1 });
      expect(firstExit.type).toBe(RemovingMessageRow);
      expect([firstExit.props.play, secondExit.props.play]).toEqual([true, true]);
      mockRemovalCompletion.mockClear();
      act(() => {
        row = create(
          <>
            {firstExit}
            {secondExit}
          </>,
        );
      });
      const collapsing = row.root.findAllByType(RemovingMessageRow);
      act(() => {
        for (const preview of collapsing) {
          const content = preview.findAllByType(View).find((view) => view.props.onLayout);
          content!.props.onLayout({ nativeEvent: { layout: { height: 42 } } });
        }
      });
      expect(mockRemovalCompletion).toHaveBeenCalledTimes(2);
      act(() => {
        for (const [complete] of mockRemovalCompletion.mock.calls) complete(true);
      });
      expect(flatList().data.length).toBe(0);
    },
  );

  it('translates the inverted list immediately and only adds history padding once settled', () => {
    const composerInset = {
      value: 0,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    const settledComposerInset = { value: 0 } as NonNullable<Props['composerInsets']>['settled'];
    const rowExtra = {
      value: 0,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    const listProps = props({
      composerInsets: { live: composerInset, settled: settledComposerInset, rowExtra },
      topInset: 48,
      bottomInset: 56,
    });
    const draw = () =>
      act(() => {
        list.update(<MessageList {...listProps} />);
      });
    const historyHeight = () =>
      StyleSheet.flatten(list.root.findByType(FlatList).props.ListFooterComponent.props.style)
        .height;
    const getTimelineTransform = () =>
      list.root
        .findAllByType(View)
        .map(({ props }) => StyleSheet.flatten(props.style)?.transform)
        .find(
          (transform) =>
            transform?.some((part: object) => 'translateY' in part) && transform.length === 1,
        );

    act(() => {
      list = create(<MessageList {...listProps} />);
    });
    const flatList = () => list.root.findByType(FlatList);
    const instance = flatList().instance;
    const scroll = jest.spyOn(instance, 'scrollToOffset');
    const tailHeight = () =>
      flatList().props.ListHeaderComponent.props.children.reduce(
        (sum: number, child: { props: { style: { height: number } } }) =>
          sum + child.props.style.height,
        0,
      );
    const newestClearance = tailHeight();
    expect(flatList().props.inverted).toBe(true);
    expect(historyHeight()).toBe(48);

    composerInset.value = 80;
    draw();
    expect(getTimelineTransform()).toEqual([{ translateY: -80 }]);
    expect(historyHeight()).toBe(48);

    composerInset.value = settledComposerInset.value = 160;
    draw();
    expect(getTimelineTransform()).toEqual([{ translateY: -160 }]);
    expect(historyHeight()).toBe(208);

    rowExtra.value = 90;
    draw();
    expect(getTimelineTransform()).toEqual([{ translateY: -160 }]);
    expect(historyHeight()).toBe(208);
    expect(tailHeight()).toBe(newestClearance + 90);
    if (Platform.OS === 'ios') {
      expect(
        flatList().findByType(ScrollView).props.animatedProps.scrollIndicatorInsets,
      ).toMatchObject({
        top: 56 + 90 + 4,
        bottom: 48 + 160 + 4,
      });
    }

    rowExtra.value = 0;
    composerInset.value = 40;
    draw();
    composerInset.value = 100;
    draw();
    expect(getTimelineTransform()).toEqual([{ translateY: -100 }]);
    expect(historyHeight()).toBe(208);

    composerInset.value = settledComposerInset.value = 0;
    draw();
    expect(historyHeight()).toBe(48);
    expect(tailHeight()).toBe(newestClearance);
    expect(flatList().instance).toBe(instance);
    expect(scroll).not.toHaveBeenCalled();
  });

  it('keeps visible Android images playing even when momentum never reports an end', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    try {
      act(() => {
        list = create(<MessageList {...props()} />);
      });
      const listProps = () => list.root.findByType(FlatList).props;
      const viewport = list.root.findByType(MessageLayoutViewport);
      const visibility = viewport.props.imageVisibility;
      viewport.props.onCellFrame('m:first-message', { y: 100, height: 90 });
      act(() => {
        listProps().onLayout({ nativeEvent: { layout: { height: 600 } } });
      });
      reportVisible([0]);
      expect(visibility.isVisible('m:first-message')).toBe(true);
      const event = {
        nativeEvent: {
          contentOffset: { y: 0 },
          layoutMeasurement: { height: 600 },
          contentSize: { height: 1800 },
        },
      };
      act(() => {
        listProps().onScrollBeginDrag();
      });
      expect(visibility.isVisible('m:first-message')).toBe(true);
      act(() => {
        listProps().onScrollEndDrag(event);
        listProps().onMomentumScrollBegin();
        jest.advanceTimersByTime(150);
      });
      expect(visibility.isVisible('m:first-message')).toBe(true);
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  it('stops and resumes playback as Android rows cross the visible viewport during a drag', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    try {
      const messages = loadedHistory(3);
      act(() => {
        list = create(<MessageList {...props({ messages })} />);
      });
      const flatList = list.root.findByType(FlatList);
      const viewport = list.root.findByType(MessageLayoutViewport);
      const visibleKey = `m:${flatList.props.data[0].message.id}`;
      const clippedKey = `m:${flatList.props.data[1].message.id}`;
      const visibility = viewport.props.imageVisibility;
      act(() => {
        viewport.props.onCellFrame(visibleKey, { y: 100, height: 100 });
        viewport.props.onCellFrame(clippedKey, { y: 440, height: 120 });
        flatList.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
      });
      reportVisible([0, 1]);
      expect(visibility.isVisible(clippedKey)).toBe(true);
      settleClip(200, 0);
      expect(visibility.isVisible(clippedKey)).toBe(false);
      expect(visibility.isVisible(visibleKey)).toBe(true);
      act(() => {
        viewport.props.onCellFrame(clippedKey, { y: 380, height: 120 });
      });
      expect(visibility.isVisible(clippedKey)).toBe(true);
      act(() => {
        viewport.props.onCellFrame(clippedKey, { y: 440, height: 120 });
      });

      const scroll = (y: number) =>
        flatList.props.onScroll({
          nativeEvent: {
            contentOffset: { y },
            layoutMeasurement: { height: 600 },
            contentSize: { height: 1200 },
          },
        });
      act(() => {
        flatList.props.onScrollBeginDrag();
        scroll(250);
      });
      expect(visibility.isVisible(visibleKey)).toBe(false);
      expect(visibility.isVisible(clippedKey)).toBe(true);
      act(() => {
        scroll(0);
      });
      expect(visibility.isVisible(visibleKey)).toBe(true);
      expect(visibility.isVisible(clippedKey)).toBe(false);
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  it('centres a measured tall reply in the clipped viewport and clamps near the tail', () => {
    const messages = loadedHistory(4);
    const target = messages[1];
    const ref = createRef<MessageListHandle>();
    const live = {
      value: 200,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    const settled = { value: 200 } as NonNullable<Props['composerInsets']>['settled'];
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages,
            composerInsets: { live, settled },
            topInset: 40,
            bottomInset: 50,
          })}
          ref={ref}
        />,
      );
    });
    const flatList = list.root.findByType(FlatList);
    const viewport = list.root.findByType(MessageLayoutViewport);
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    act(() => {
      flatList.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
    });
    act(() => {
      viewport.props.onCellFrame(`m:${target.id}`, { y: 500, height: 300 });
      ref.current!.scrollToMessage(target);
    });
    expect(scroll).toHaveBeenLastCalledWith({ offset: 445, animated: true });
    act(() => {
      viewport.props.onCellFrame(`m:${target.id}`, { y: 20, height: 300 });
      ref.current!.scrollToMessage(target);
    });
    expect(scroll).toHaveBeenLastCalledWith({ offset: 0, animated: true });

    const scrollToIndex = jest
      .spyOn(FlatList.prototype, 'scrollToIndex')
      .mockImplementation(() => {});
    act(() => {
      viewport.props.onCellFrame(`m:${target.id}`, null);
      ref.current!.scrollToMessage(target);
    });
    expect(scrollToIndex).toHaveBeenLastCalledWith({
      index: flatList.props.data.get(target.id),
      viewPosition: 0.5,
      viewOffset: -95,
      animated: true,
    });
  });

  function settleClip(inset: number, previousInset: number) {
    const viewport = (clip: number) => ({ clip, hasComposerClip: clip > 0 });
    const updateClip = mockClipReaction.mock.lastCall![1];
    act(() => {
      updateClip(viewport(inset), viewport(previousInset));
    });
  }

  it('defers the newer edge after a footer-only resize and resumes on deliberate scrolling', () => {
    const settled = {
      value: 0,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['settled'];
    const live = {
      value: 0,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    const initial = props({
      anchored: true,
      hasMoreNewer: true,
      composerInsets: { live, settled },
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const flatList = () => list.root.findByType(FlatList).props;
    const event = (y: number, height: number) => ({
      nativeEvent: {
        contentOffset: { y },
        layoutMeasurement: { height: 600 },
        contentSize: { height },
      },
    });
    act(() => {
      flatList().onContentSizeChange(400, 2000);
      flatList().onScroll(event(400, 2000));
      settled.value = 180;
      flatList().onContentSizeChange(400, 2180);
      flatList().onStartReached();
    });
    expect(initial.onLoadNewer).not.toHaveBeenCalled();
    act(() => {
      flatList().onScrollBeginDrag();
      flatList().onScroll(event(430, 2180));
    });
    expect(initial.onLoadNewer).not.toHaveBeenCalled();
    act(() => {
      flatList().onScroll(event(410, 2180));
    });
    expect(initial.onLoadNewer).toHaveBeenCalledTimes(1);
  });

  it('keeps an incoming message staged when its data update coincides with a footer-only resize', () => {
    const settled = {
      value: 0,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['settled'];
    const live = {
      value: 0,
      get() {
        return this.value;
      },
    } as NonNullable<Props['composerInsets']>['live'];
    const history = loadedHistory(80).map((item) => ({ ...item, senderPubkey: 'peer' }));
    const initial = props({ messages: history, composerInsets: { live, settled } });
    const flatList = () => list.root.findByType(FlatList).props;
    const event = (y: number, height: number) => ({
      nativeEvent: {
        contentOffset: { y },
        layoutMeasurement: { height: 600 },
        contentSize: { height },
      },
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    act(() => {
      flatList().onContentSizeChange(400, 3000);
      flatList().onScroll(event(420, 3000));
    });
    const previousData = flatList().data;
    const newest = history[history.length - 1];
    const incoming = { ...newest, id: 'incoming', orderAt: newest.orderAt + 1000 };
    act(() => {
      list.update(<MessageList {...initial} messages={[...history, incoming]} />);
    });
    expect(flatList().data).not.toBe(previousData);
    expect(flatList().data.length).toBe(history.length);

    act(() => {
      settled.value = 180;
      flatList().onContentSizeChange(400, 3180);
      flatList().onStartReached();
    });
    expect(flatList().data.length).toBe(history.length);
    act(() => {
      flatList().onScrollBeginDrag();
      flatList().onScroll(event(400, 3180));
    });
    expect(flatList().data.length).toBe(history.length + 1);
  });

  it('replays the Android newest edge on finger-up after the drag idle timer has fired', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    try {
      const settled = {
        value: 0,
        get() {
          return this.value;
        },
      } as NonNullable<Props['composerInsets']>['settled'];
      const live = {
        value: 0,
        get() {
          return this.value;
        },
      } as NonNullable<Props['composerInsets']>['live'];
      const initial = props({
        anchored: true,
        hasMoreNewer: true,
        composerInsets: { live, settled },
      });
      const flatList = () => list.root.findByType(FlatList).props;
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      act(() => {
        flatList().onContentSizeChange(400, 2000);
        settled.value = 180;
        flatList().onContentSizeChange(400, 2180);
        flatList().onStartReached();
      });
      expect(initial.onLoadNewer).not.toHaveBeenCalled();
      act(() => {
        flatList().onScrollBeginDrag();
        jest.advanceTimersByTime(350);
      });
      const event = {
        nativeEvent: {
          contentOffset: { y: 0 },
          layoutMeasurement: { height: 600 },
          contentSize: { height: 2180 },
        },
      };
      act(() => {
        flatList().onMomentumScrollEnd(event);
      });
      expect(initial.onLoadNewer).not.toHaveBeenCalled();
      act(() => {
        flatList().onScrollEndDrag(event);
      });
      expect(initial.onLoadNewer).toHaveBeenCalledTimes(1);
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  it('keeps the date only in its row while scrolling away from the day boundary', () => {
    const live = { value: 0 } as NonNullable<Props['composerInsets']>['live'];
    const settled = { value: 0 } as NonNullable<Props['composerInsets']>['settled'];
    const initial = props({ messages: loadedHistory(3), composerInsets: { live, settled } });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const expectInlineDateOnly = () => {
      const date = list.root.findByType(DateSeparator);
      expect(list.root.findAllByType(DatePill)).toHaveLength(1);
      expect(date.findByType(DatePill).props.label).toBe(date.props.label);
    };
    expectInlineDateOnly();
    act(() => {
      list.root.findByType(FlatList).props.onScrollBeginDrag();
      scrollTimedList(100);
    });
    reportVisible([0, 1]);
    expectInlineDateOnly();
    settleClip(200, 0);
    expectInlineDateOnly();
  });

  it('recomputes the unread action after clipping even without new FlatList viewability tokens', () => {
    const messages = loadedHistory(80);
    const settled = { value: 0 } as NonNullable<Props['composerInsets']>['settled'];
    const live = { value: 0 } as NonNullable<Props['composerInsets']>['live'];
    const unread = messages[0];
    const initial = props({
      messages,
      firstUnreadId: unread.id,
      firstUnreadOrderAt: unread.orderAt,
      unreadCount: 80,
      composerInsets: { live, settled },
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const flatList = list.root.findByType(FlatList).props;
    const viewport = list.root.findByType(MessageLayoutViewport);
    const index = flatList.data.get(unread.id);
    const newer = flatList.data[index - 1].message;
    act(() => {
      viewport.props.onCellFrame(`m:${unread.id}`, { y: 370, height: 190 });
      viewport.props.onCellFrame(`m:${newer.id}`, { y: 260, height: 110 });
      flatList.onLayout({ nativeEvent: { layout: { height: 600 } } });
      row?.unmount();
      row = create(flatList.renderItem({ item: flatList.data[index], index }));
    });
    const divider = row.root.find(
      (node) => typeof node.type === 'function' && node.type.name === 'UnreadDivider',
    );
    act(() => {
      divider.props.onLayout({ nativeEvent: { layout: { y: 20, height: 30 } } });
    });
    reportVisible([index - 1, index]);
    expect(visibleScrollButtons(list)).toHaveLength(0);
    settleClip(200, 0);
    expect(visibleScrollButtons(list)[0].props.accessibilityLabel).toBe('chat.scroll_to_unread');
    settleClip(0, 200);
    expect(visibleScrollButtons(list)).toHaveLength(0);
  });

  it('shows the unread action when an Electron multiline composer covers the divider', () => {
    const messages = loadedHistory(80);
    const rowExtra = { value: 0 } as NonNullable<Props['composerInsets']>['live'];
    const live = { value: 0 } as NonNullable<Props['composerInsets']>['live'];
    const settled = { value: 0 } as NonNullable<Props['composerInsets']>['settled'];
    const unread = messages[0];
    jest.spyOn(FlatList.prototype, 'getScrollableNode').mockReturnValue({
      getBoundingClientRect: () => ({ top: 100, bottom: 700, height: 600 }),
    });
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages,
            firstUnreadId: unread.id,
            firstUnreadOrderAt: unread.orderAt,
            unreadCount: 80,
            composerInsets: { live, settled, rowExtra, inline: true },
            bottomInset: 48,
          })}
        />,
      );
    });
    const flatList = list.root.findByType(FlatList).props;
    const index = flatList.data.get(unread.id);
    let dividerTop = 540;
    act(() => {
      flatList.onLayout({ nativeEvent: { layout: { height: 600 } } });
      row?.unmount();
      row = create(flatList.renderItem({ item: flatList.data[index], index }));
    });
    const divider = row.root.find(
      (node) => typeof node.type === 'function' && node.type.name === 'UnreadDivider',
    );
    divider.props.viewRef.current = {
      getBoundingClientRect: () => ({ top: dividerTop, bottom: dividerTop + 24, height: 24 }),
    };
    reportVisible([index - 1, index]);
    expect(visibleScrollButtons(list)).toHaveLength(0);

    const [readClip, updateClip] = mockClipReaction.mock.lastCall!;
    const previous = readClip();
    rowExtra.value = 90;
    expect(readClip()).toMatchObject({ rowExtra: 90, hasComposerClip: true });
    act(() => {
      updateClip(readClip(), previous);
    });
    expect(visibleScrollButtons(list)).toHaveLength(0);

    dividerTop = 570;
    act(() => {
      scrollTimedList(30);
    });
    expect(visibleScrollButtons(list)[0]?.props.accessibilityLabel).toBe('chat.scroll_to_unread');

    dividerTop = 540;
    act(() => {
      scrollTimedList(0);
    });
    expect(visibleScrollButtons(list)).toHaveLength(0);
  });

  it('restores tail follow when Android omits both drag-end and touch-cancel', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    try {
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
      const initial = props();
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      const flatList = () => list.root.findByType(FlatList).props;
      act(() => {
        flatList().onScrollBeginDrag();
        jest.advanceTimersByTime(250);
      });
      const visibility = list.root.findByType(MessageLayoutViewport).props.imageVisibility;
      expect(visibility.isActive()).toBe(true);
      act(() => {
        for (const y of [80, 0]) {
          flatList().onScroll({
            nativeEvent: {
              contentOffset: { y },
              layoutMeasurement: { height: 600 },
              contentSize: { height: 1000 },
            },
          });
        }
      });
      expect(visibility.isActive()).toBe(true);
      const messages = [
        message,
        { ...message, id: 'incoming', senderPubkey: 'peer', orderAt: message.orderAt + 1000 },
      ];
      act(() => {
        list.update(<MessageList {...initial} messages={messages} />);
      });
      act(() => {
        flatList().onContentSizeChange(400, 1000);
      });
      expect(scroll).toHaveBeenCalledWith({ offset: 0, animated: false });
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  it('preserves a held Android drag during scrolling and resumes tail follow on native cancellation', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    mockHasTimelineTouchView = true;
    try {
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
      const inset = {
        value: 0,
        get() {
          return this.value;
        },
      } as NonNullable<Props['composerInsets']>['live'];
      const initial = props({ composerInsets: { live: inset, settled: inset } });
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      const flatList = () => list.root.findByType(FlatList).props;
      const visibility = list.root.findByType(MessageLayoutViewport).props.imageVisibility;
      const scrollEvent = (y: number) => ({
        nativeEvent: {
          contentOffset: { y },
          layoutMeasurement: { height: 600 },
          contentSize: { height: 1000 },
        },
      });
      expect(flatList().onTouchCancel).toBeUndefined();
      act(() => {
        flatList().onScrollBeginDrag();
        jest.advanceTimersByTime(350);
      });
      expect(visibility.isActive()).toBe(true);
      act(() => {
        flatList().onScroll(scrollEvent(40));
      });
      expect(visibility.isActive()).toBe(true);

      const incoming = {
        ...message,
        id: 'incoming-held',
        senderPubkey: 'peer',
        orderAt: message.orderAt + 1000,
      };
      act(() => {
        list.update(<MessageList {...initial} messages={[message, incoming]} />);
      });
      scroll.mockClear();
      act(() => {
        flatList().onContentSizeChange(400, 1300);
      });
      expect(scroll).not.toHaveBeenCalled();

      act(() => {
        flatList().onScroll(scrollEvent(0));
      });
      act(() => {
        list.root.findByType(MockTimelineTouchView).props.onTouchCancelled();
      });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(visibility.isActive()).toBe(true);
      const afterCancel = {
        ...incoming,
        id: 'incoming-after-cancel',
        orderAt: incoming.orderAt + 1000,
      };
      act(() => {
        list.update(<MessageList {...initial} messages={[message, incoming, afterCancel]} />);
      });
      act(() => {
        flatList().onContentSizeChange(400, 1500);
      });
      expect(scroll).toHaveBeenCalledWith({ offset: 0, animated: false });
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  it('discards the old gesture when the Android timeline waits for and mounts a new list window', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    mockHasTimelineTouchView = true;
    try {
      const inset = {
        value: 0,
        get() {
          return this.value;
        },
      } as NonNullable<Props['composerInsets']>['live'];
      const initial = props({ composerInsets: { live: inset, settled: inset } });
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      const originalList = list.root.findByType(FlatList);
      const viewport = list.root.findByType(MessageLayoutViewport);
      const visibility = viewport.props.imageVisibility;
      const messageKey = `m:${message.id}`;
      act(() => {
        viewport.props.onCellFrame(messageKey, { y: 100, height: 90 });
        originalList.props.onLayout({ nativeEvent: { layout: { height: 600 } } });
      });
      reportVisible([0]);
      act(() => {
        originalList.props.onScrollBeginDrag();
      });
      expect(visibility.isVisible(messageKey)).toBe(true);

      act(() => {
        list.update(<MessageList {...initial} />);
      });
      expect(list.root.findByType(FlatList).instance).toBe(originalList.instance);
      expect(visibility.isVisible(messageKey)).toBe(true);

      const target = { ...message, id: 'new-window-target', orderAt: message.orderAt - 1000 };
      const focus = { focusMessageId: target.id };
      act(() => {
        list.update(<MessageList {...initial} {...focus} />);
      });
      expect(list.root.findAllByType(FlatList)).toHaveLength(0);
      expect(visibility.isVisible(messageKey)).toBe(false);
      act(() => {
        list.update(<MessageList {...initial} {...focus} messages={[target, message]} />);
      });
      const replacement = list.root.findByType(FlatList);
      expect(replacement.instance).not.toBe(originalList.instance);
      expect(visibility.isActive()).toBe(true);
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  it('resumes visible Android images after a drag is interrupted by losing focus', () => {
    const android = jest.replaceProperty(Platform, 'OS', 'android');
    jest.useFakeTimers();
    try {
      const initial = props();
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      const flatList = () => list.root.findByType(FlatList).props;
      const viewport = list.root.findByType(MessageLayoutViewport);
      const visibility = viewport.props.imageVisibility;
      const key = `m:${message.id}`;
      act(() => {
        viewport.props.onCellFrame(key, { y: 100, height: 90 });
        flatList().onLayout({ nativeEvent: { layout: { height: 600 } } });
      });
      reportVisible([0]);
      expect(visibility.isVisible(key)).toBe(true);
      act(() => {
        flatList().onScrollBeginDrag();
      });
      expect(visibility.isVisible(key)).toBe(true);
      act(() => {
        list.update(<MessageList {...initial} liveDataEnabled={false} />);
      });
      act(() => {
        jest.advanceTimersByTime(350);
        flatList().onMomentumScrollBegin();
      });
      expect(visibility.isVisible(key)).toBe(false);
      act(() => {
        list.update(<MessageList {...initial} />);
      });
      expect(visibility.isVisible(key)).toBe(true);
    } finally {
      android.restore();
      jest.useRealTimers();
    }
  });

  function renderOldestRow() {
    const flatList = list.root.findByType(FlatList);
    const index = flatList.props.data.length - 1;
    act(() => {
      row?.unmount();
      row = create(flatList.props.renderItem({ item: flatList.props.data[index], index }));
    });
    return row.root.findAllByType(DateSeparator);
  }

  it.each(['light', 'dark'])('shows the first message date capsule in %s mode', (preference) => {
    mockPreference = preference;
    act(() => {
      list = create(<MessageList {...props()} />);
    });
    const [date, ...others] = renderOldestRow();
    expect(others).toHaveLength(0);
    expect(StyleSheet.flatten(date.findByType(DatePill).parent!.props.style)).toMatchObject({
      marginVertical: 12,
    });
    expect(row.root.findByType(MessageBubble).props.separatorAbove).toBe(true);
  });

  it('shows the capsule when an unknown boundary resolves to the start of history', () => {
    const initial = props({ oldestBoundary: undefined });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    expect(renderOldestRow()).toHaveLength(0);
    act(() => {
      list.update(<MessageList {...initial} oldestBoundary={null} />);
    });
    expect(renderOldestRow()).toHaveLength(1);
  });

  function loadedHistory(count: number): Props['messages'] {
    return Array.from({ length: count }, (_, index) => ({
      ...message,
      id: `message-${index}`,
      orderAt: index + 1,
    }));
  }

  it('keeps the full buffer and stabilizes short drags only on Android', () => {
    act(() => {
      list = create(<MessageList {...props()} />);
    });
    const timeline = list.root.findByType(FlatList).props;
    expect(timeline.windowSize).toBe(21);
    expect(timeline.removeClippedSubviews).toBe(false);
    expect(timeline.windowShiftThreshold).toBe(Platform.OS === 'android' ? 0.4 : undefined);
  });

  it('prepares only new messages and the previous edge when appending history', () => {
    const history = loadedHistory(40);
    const initial = props({
      messages: history.slice(20),
      oldestBoundary: { createdAt, senderPubkey: 'self' },
    });
    const prepare = jest.mocked(prepareMessagePresentation);
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    prepare.mockClear();
    act(() => {
      list.update(
        <MessageList
          {...initial}
          loadingOlder
          oldestBoundary={{ createdAt, senderPubkey: 'self' }}
        />,
      );
    });
    expect(prepare).not.toHaveBeenCalled();
    act(() => {
      list.update(<MessageList {...initial} messages={history} reactionsByMessageId={{}} />);
    });
    const ids = prepare.mock.calls.map(([input]) => input.messageId);
    expect(ids.sort()).toEqual(
      history
        .slice(0, 21)
        .map((item) => item.id)
        .sort(),
    );
  });

  it('refreshes the group sender label when only the preceding peer changes', () => {
    const initial = props({
      messages: [{ ...message, senderPubkey: 'alice' }],
      group: true,
      oldestBoundary: { createdAt, senderPubkey: 'alice' },
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    expect(list.root.findByType(MessageBubble).props.showGroupSenderName).toBe(false);
    act(() => {
      list.update(<MessageList {...initial} oldestBoundary={{ createdAt, senderPubkey: 'bob' }} />);
    });
    expect(list.root.findByType(MessageBubble).props.showGroupSenderName).toBe(true);
  });

  it('updates a retained row when its quote, reaction, selection or delivery changes', () => {
    const history = loadedHistory(3);
    const target = history[0];
    const reply = { ...history[2], replyToId: target.id };
    const initial = props({ messages: [history[1], reply], selectionMode: true });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const bubble = () =>
      list.root.findAllByType(MessageBubble).find((node) => node.props.rumorId === reply.id)!.props;
    expect(bubble().replyTo.contentPreview).toBe('…');
    const reactions = [
      { emoji: '👍', customEmoji: null, count: 1, selfReacted: false, selfReactionId: null },
    ];
    let current = initial;
    function update(change: Partial<Props>) {
      current = { ...current, ...change };
      act(() => {
        list.update(<MessageList {...current} />);
      });
    }
    update({ referencedById: { [target.id]: target } });
    expect(bubble().replyTo.contentPreview).toBe(target.content);
    update({ reactionsByMessageId: { [reply.id]: reactions } });
    expect(bubble().reactions).toBe(reactions);
    update({ selectedIds: new Set([reply.id]) });
    expect(bubble().selected).toBe(true);
    update({
      deliveriesByMessageId: {
        [reply.id]: { rumorId: reply.id, phase: 'signing', copies: [] },
      },
    });
    expect(bubble().persistedDelivery.phase).toBe('signing');
    update({ deletedMessageIds: new Set([target.id]) });
    expect(bubble().replyTo.contentPreview).toBe('chat.message_delete.deleted');
    expect(bubble().onPressReply).toBeUndefined();
  });

  function reportVisible(indices: number[]) {
    const flatList = list.root.findByType(FlatList);
    act(() => {
      flatList.props.onViewableItemsChanged({
        viewableItems: indices.map((index) => ({
          item: flatList.props.data[index],
          index,
          isViewable: true,
          key: flatList.props.keyExtractor(flatList.props.data[index]),
        })),
      });
    });
  }

  it('uses the supplied sender name for replies with live profiles disabled', () => {
    const target = { ...message, id: 'quoted', senderPubkey: 'peer' };
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages: [{ ...message, replyToId: target.id }],
            referencedById: { [target.id]: target },
            liveDataEnabled: false,
            peerDisplayName: 'Sophie',
          })}
        />,
      );
    });
    renderOldestRow();
    expect(row.root.findByType(MessageBubble).props.replyTo.senderDisplayName).toBe('Sophie');
  });

  it.each(['light', 'dark'])(
    'jumps to an unloaded reply without requesting history in %s mode',
    (preference) => {
      mockPreference = preference;
      const target = { ...message, id: 'old-target', orderAt: 1 };
      const onLoadOlder = jest.fn();
      const onFocusAnchor = jest.fn();
      act(() => {
        list = create(
          <MessageList
            {...props({
              messages: [{ ...message, replyToId: target.id }],
              hasMore: true,
              referencedById: { [target.id]: target },
              onLoadOlder,
              onFocusAnchor,
            })}
          />,
        );
      });
      reportVisible([0]);
      renderOldestRow();
      act(() => {
        row.root.findByType(MessageBubble).props.onPressReply();
      });

      expect(onLoadOlder).not.toHaveBeenCalled();
      expect(onFocusAnchor).toHaveBeenCalledWith({ id: target.id, orderAt: target.orderAt });
    },
  );

  it.each([
    { targetIndex: 49, direct: false },
    { targetIndex: 50, direct: false },
    { targetIndex: 51, direct: true },
  ])('bounds scrolling to a loaded target at index $targetIndex', ({ targetIndex, direct }) => {
    const history = loadedHistory(80);
    const target = history[history.length - 1 - targetIndex];
    const ref = createRef<MessageListHandle>();
    const onLoadOlder = jest.fn();
    const onFocusAnchor = jest.fn();
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(
        <MessageList
          {...props({ messages: history, hasMore: true, onLoadOlder, onFocusAnchor })}
          ref={ref}
        />,
      );
    });
    reportVisible([0, 1, 2, 3, 4, 5]);
    scroll.mockClear();
    act(() => {
      ref.current!.scrollToMessage(target);
    });
    expect(onLoadOlder).not.toHaveBeenCalled();
    if (direct) {
      expect(onFocusAnchor).toHaveBeenCalledWith({ id: target.id, orderAt: target.orderAt });
      expect(scroll).not.toHaveBeenCalledWith(expect.objectContaining({ animated: true }));
    } else {
      expect(onFocusAnchor).not.toHaveBeenCalled();
      expect(scroll).toHaveBeenCalledWith({
        index: targetIndex,
        viewPosition: 0.5,
        animated: true,
      });
    }
  });

  it.each([false, true])(
    'uses loaded message positions regardless of viewability callbacks (%s)',
    (stale) => {
      const history = loadedHistory(100);
      const target = history[0];
      const source = { ...history[1], replyToId: target.id };
      history[1] = source;
      const onLoadOlder = jest.fn();
      const onFocusAnchor = jest.fn();
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(
          <MessageList {...props({ messages: history, onLoadOlder, onFocusAnchor })} />,
        );
      });
      if (stale) reportVisible([0, 1]);
      const flatList = list.root.findByType(FlatList);
      const index = Array.from(
        flatList.props.data as ArrayLike<{ message?: { id: string } }>,
      ).findIndex((item) => item.message?.id === source.id);
      act(() => {
        row = create(flatList.props.renderItem({ item: flatList.props.data[index], index }));
      });
      scroll.mockClear();
      act(() => {
        row.root.findByType(MessageBubble).props.onPressReply();
      });
      expect(scroll).toHaveBeenCalledWith({ index: 99, viewPosition: 0.5, animated: true });
      expect(onFocusAnchor).not.toHaveBeenCalled();
      expect(onLoadOlder).not.toHaveBeenCalled();
    },
  );

  it('keeps a nearby late-arriving reply smooth after the live tail replaces a row', () => {
    const history = loadedHistory(100);
    const target = { ...message, id: 'late-target', orderAt: 90.5 };
    history[85] = { ...history[85], replyToId: target.id };
    const source = history[85];
    const onFocusAnchor = jest.fn();
    const initial = props({
      messages: history,
      onFocusAnchor,
      referencedById: { [target.id]: target },
    });
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const refreshed = [
      ...history.slice(0, 84),
      ...history.slice(85, 90),
      target,
      ...history.slice(90),
    ];
    act(() => {
      list.update(<MessageList {...initial} messages={refreshed} />);
    });
    const flatList = list.root.findByType(FlatList);
    const index = Array.from(
      flatList.props.data as ArrayLike<{ message?: { id: string } }>,
    ).findIndex((item) => item.message?.id === source.id);
    act(() => {
      row = create(flatList.props.renderItem({ item: flatList.props.data[index], index }));
    });
    scroll.mockClear();
    act(() => {
      row.root.findByType(MessageBubble).props.onPressReply();
    });
    expect(scroll).toHaveBeenCalledWith({ index: 10, viewPosition: 0.5, animated: true });
    expect(onFocusAnchor).not.toHaveBeenCalled();
  });

  it('measures a pending attachment reply from its own loaded position', () => {
    const history = loadedHistory(100);
    const target = history[2];
    const onFocusAnchor = jest.fn();
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages: history,
            onFocusAnchor,
            pendingAttachments: [
              {
                accountPubkey: 'self',
                conversationKey: 'peer',
                tempId: 'old-upload',
                localUri: 'local-file',
                mime: 'application/octet-stream',
                status: 'paused',
                messageOrderAt: 6,
                replyToId: target.id,
              },
            ],
          })}
        />,
      );
    });
    const flatList = list.root.findByType(FlatList);
    const index = flatList.props.data.pendingIndex('old-upload');
    act(() => {
      row = create(flatList.props.renderItem({ item: flatList.props.data[index], index }));
    });
    const pending = row.root.findByType(PendingAttachmentBubble).props;
    expect(pending.replyTo.contentPreview).toBe(target.content);
    scroll.mockClear();
    act(() => {
      pending.onPressReply();
    });
    expect(scroll).toHaveBeenCalledWith({ index: 98, viewPosition: 0.5, animated: true });
    expect(onFocusAnchor).not.toHaveBeenCalled();
  });

  it('uses fresh positions for a nearby quote after a far jump and forward paging', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(120);
      const farTarget = history[40];
      const nearTarget = history[48];
      history[119] = { ...history[119], replyToId: farTarget.id };
      history[50] = { ...history[50], replyToId: nearTarget.id };
      const onFocusAnchor = jest.fn();
      const initial = props({ messages: history, onFocusAnchor });
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      const tail = list.root.findByType(FlatList);
      act(() => {
        row = create(tail.props.renderItem({ item: tail.props.data[0], index: 0 }));
      });
      act(() => {
        row.root.findByType(MessageBubble).props.onPressReply();
      });
      expect(onFocusAnchor).toHaveBeenCalledWith({ id: farTarget.id, orderAt: farTarget.orderAt });

      act(() => {
        list.update(<MessageList {...initial} messages={history.slice(20, 61)} anchored />);
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      const focused = list.root.findByType(FlatList);
      act(() => {
        row.unmount();
        row = create(focused.props.renderItem({ item: focused.props.data[10], index: 10 }));
      });
      const retainedNearPress = row.root.findByType(MessageBubble).props.onPressReply;
      act(() => {
        list.update(<MessageList {...initial} messages={history.slice(20, 86)} anchored />);
      });
      scroll.mockClear();
      act(() => {
        retainedNearPress();
      });
      expect(scroll).toHaveBeenCalledWith({ index: 37, viewPosition: 0.5, animated: true });
      expect(scroll).not.toHaveBeenCalledWith(expect.objectContaining({ index: 12 }));
      expect(onFocusAnchor).toHaveBeenCalledTimes(1);
      scroll.mockClear();
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('uses the committed window when a memoized row retains its old reply callback', () => {
    const history = loadedHistory(41);
    const target = history[28]; // Initial index 12, later index 37.
    history[30] = { ...history[30], replyToId: target.id }; // Source index 10, later 35.
    const onFocusAnchor = jest.fn();
    const initial = props({ messages: history, anchored: true, onFocusAnchor });
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const flatList = list.root.findByType(FlatList);
    act(() => {
      row = create(flatList.props.renderItem({ item: flatList.props.data[10], index: 10 }));
    });
    const retainedPress = row.root.findByType(MessageBubble).props.onPressReply;
    const newer = Array.from({ length: 25 }, (_, index) => ({
      ...message,
      id: `newer-${index}`,
      orderAt: 42 + index,
    }));
    act(() => {
      list.update(<MessageList {...initial} messages={[...history, ...newer]} />);
    });
    scroll.mockClear();
    act(() => {
      retainedPress();
    });
    expect(scroll).toHaveBeenCalledWith({ index: 37, viewPosition: 0.5, animated: true });
    expect(onFocusAnchor).not.toHaveBeenCalled();
  });

  it('keeps an old row callback smooth when its target becomes loaded by pagination', () => {
    const history = loadedHistory(41);
    const target = { ...message, id: 'newly-loaded-target', orderAt: 0 };
    history[20] = { ...history[20], replyToId: target.id };
    const onFocusAnchor = jest.fn();
    const initial = props({
      messages: history,
      anchored: true,
      onFocusAnchor,
      referencedById: { [target.id]: target },
    });
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const flatList = list.root.findByType(FlatList);
    act(() => {
      row = create(flatList.props.renderItem({ item: flatList.props.data[20], index: 20 }));
    });
    const retainedPress = row.root.findByType(MessageBubble).props.onPressReply;
    const older = Array.from({ length: 14 }, (_, index) => ({
      ...message,
      id: `older-${index}`,
      orderAt: index - 14,
    }));
    act(() => {
      list.update(<MessageList {...initial} messages={[...older, target, ...history]} />);
    });
    scroll.mockClear();
    act(() => {
      retainedPress();
    });
    expect(scroll).toHaveBeenCalledWith({ index: 41, viewPosition: 0.5, animated: true });
    expect(onFocusAnchor).not.toHaveBeenCalled();
  });

  it('uses the actual mounted target position instead of RN Web height estimates', () => {
    const history = loadedHistory(59);
    const target = history[30]; // Target index 28, source index 26.
    history[32] = { ...history[32], replyToId: target.id };
    const node = {
      scrollTop: 2071,
      scrollHeight: 6963,
      clientHeight: 793,
      getBoundingClientRect: () => ({ top: 0, height: 793 }),
      querySelectorAll: () => [
        {
          getAttribute: () => target.id,
          getBoundingClientRect: () => ({ top: 80, height: 200 }),
        },
      ],
    };
    jest.spyOn(FlatList.prototype, 'getScrollableNode').mockReturnValue(node);
    const byIndex = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    const byOffset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    const onFocusAnchor = jest.fn();
    act(() => {
      list = create(
        <MessageList
          {...props({
            messages: history,
            anchored: true,
            onFocusAnchor,
            topInset: 50,
            bottomInset: 100,
          })}
        />,
      );
    });
    const flatList = list.root.findByType(FlatList);
    act(() => {
      row = create(flatList.props.renderItem({ item: flatList.props.data[26], index: 26 }));
    });
    byIndex.mockClear();
    byOffset.mockClear();
    act(() => {
      row.root.findByType(MessageBubble).props.onPressReply();
    });
    expect(byOffset).toHaveBeenCalledWith({ offset: 2262.5, animated: true });
    expect(byIndex).not.toHaveBeenCalled();
    expect(onFocusAnchor).not.toHaveBeenCalled();
  });

  it('does not use a visible range to make a distant loaded target smooth', () => {
    const history = loadedHistory(100);
    const ref = createRef<MessageListHandle>();
    const onFocusAnchor = jest.fn();
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(<MessageList {...props({ messages: history, onFocusAnchor })} ref={ref} />);
    });
    reportVisible([70, 71, 72, 73, 74, 75]);
    scroll.mockClear();
    const target = history[100 - 1 - 65];
    act(() => {
      ref.current!.scrollToMessage(target);
    });
    expect(scroll).not.toHaveBeenCalledWith(expect.objectContaining({ animated: true }));
    expect(onFocusAnchor).toHaveBeenCalledWith({ id: target.id, orderAt: target.orderAt });
  });

  it('does not load a margin above a nearby target at the oldest loaded edge', () => {
    const history = loadedHistory(6);
    const ref = createRef<MessageListHandle>();
    const onLoadOlder = jest.fn();
    const onFocusAnchor = jest.fn();
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(
        <MessageList
          {...props({ messages: history, hasMore: true, onLoadOlder, onFocusAnchor })}
          ref={ref}
        />,
      );
    });
    reportVisible([0, 1]);
    scroll.mockClear();
    act(() => {
      ref.current!.scrollToMessage(history[0]);
    });
    expect(scroll).toHaveBeenCalledWith({ index: 5, viewPosition: 0.5, animated: true });
    expect(onLoadOlder).not.toHaveBeenCalled();
    expect(onFocusAnchor).not.toHaveBeenCalled();
  });

  it('honours reduced motion for a nearby source', () => {
    mockReducedMotion = true;
    const history = loadedHistory(6);
    const ref = createRef<MessageListHandle>();
    const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
    act(() => {
      list = create(<MessageList {...props({ messages: history })} ref={ref} />);
    });
    reportVisible([0, 1]);
    scroll.mockClear();
    act(() => {
      ref.current!.scrollToMessage(history[0]);
    });
    expect(scroll).toHaveBeenCalledWith({ index: 5, viewPosition: 0.5, animated: false });
  });

  it('repositions a repeated far target and overrides the original search target', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(80);
      const target = history[0];
      const ref = createRef<MessageListHandle>();
      const onFocusAnchor = jest.fn();
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(
          <MessageList
            {...props({
              messages: history,
              anchored: true,
              focusMessageId: history[79].id,
              onFocusAnchor,
            })}
            ref={ref}
          />,
        );
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      reportVisible([0, 1]);
      const previousList = list.root.findByType(FlatList).instance;
      act(() => {
        ref.current!.scrollToMessage(target);
      });
      expect(list.root.findByType(FlatList).instance).not.toBe(previousList);
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).toHaveBeenLastCalledWith({ index: 79, viewPosition: 0.5, animated: false });
      scroll.mockClear();
      reportVisible([0, 1]);
      act(() => {
        ref.current!.scrollToMessage(target);
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).toHaveBeenCalledWith({ index: 79, viewPosition: 0.5, animated: false });
      expect(onFocusAnchor).toHaveBeenCalledTimes(2);
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('cancels an earlier focus correction when a newer nearby jump starts', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(80);
      const ref = createRef<MessageListHandle>();
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(<MessageList {...props({ messages: history, anchored: true })} ref={ref} />);
      });
      reportVisible([0, 1]);
      act(() => {
        ref.current!.scrollToMessage(history[0]);
      });
      act(() => {
        jest.advanceTimersByTime(20);
      });
      expect(scroll).toHaveBeenCalledWith({ index: 79, viewPosition: 0.5, animated: false });
      reportVisible([0, 1]);
      act(() => {
        ref.current!.scrollToMessage(history[77]);
      });
      scroll.mockClear();
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('retries the target identity at its new index after rows arrive', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(80);
      const ref = createRef<MessageListHandle>();
      const initial = props({ messages: history });
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(<MessageList {...initial} ref={ref} />);
      });
      reportVisible([0, 1]);
      act(() => {
        ref.current!.scrollToMessage(history[59]);
      });
      act(() => {
        list.root.findByType(FlatList).props.onScrollToIndexFailed({
          index: 20,
          highestMeasuredFrameIndex: 10,
          averageItemLength: 0,
        });
      });
      act(() => {
        list.update(
          <MessageList
            {...initial}
            messages={[...history, { ...message, id: 'new-arrival', orderAt: 81 }]}
            ref={ref}
          />,
        );
      });
      scroll.mockClear();
      act(() => {
        jest.advanceTimersByTime(80);
      });
      expect(scroll).toHaveBeenCalledWith({ index: 21, viewPosition: 0.5, animated: false });
      expect(scroll).not.toHaveBeenCalledWith(expect.objectContaining({ index: 20 }));
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('discards a failed-scroll retry when a newer jump starts', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(80);
      const ref = createRef<MessageListHandle>();
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(<MessageList {...props({ messages: history })} ref={ref} />);
      });
      reportVisible([0, 1]);
      act(() => {
        ref.current!.scrollToMessage(history[59]);
      });
      act(() => {
        list.root.findByType(FlatList).props.onScrollToIndexFailed({
          index: 20,
          highestMeasuredFrameIndex: 10,
          averageItemLength: 0,
        });
      });
      act(() => {
        ref.current!.scrollToMessage(history[77]);
      });
      scroll.mockClear();
      act(() => {
        jest.advanceTimersByTime(80);
      });
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('does not let a delayed return-to-tail correction override a reply jump', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(30);
      const ref = createRef<MessageListHandle>();
      const initial = props({ messages: history });
      jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      const offset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
      act(() => {
        list = create(<MessageList {...initial} ref={ref} />);
      });
      act(() => {
        list.update(<MessageList {...initial} tailJumpVersion={1} ref={ref} />);
      });
      act(() => {
        jest.advanceTimersByTime(20);
      });
      reportVisible([0, 1]);
      act(() => {
        ref.current!.scrollToMessage(history[9]);
      });
      offset.mockClear();
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(offset).not.toHaveBeenCalled();
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('scrolls to the same search hit again when a new request arrives', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(40);
      const target = history[19];
      const initial = props({ messages: history, anchored: true, focusMessageId: target.id });
      const scroll = jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      act(() => {
        list = create(<MessageList {...initial} focusRequestId="first" />);
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).toHaveBeenCalledWith({ index: 20, viewPosition: 0.5, animated: false });
      scroll.mockClear();

      act(() => {
        list.update(<MessageList {...initial} focusRequestId="first" />);
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).not.toHaveBeenCalled();

      act(() => {
        list.update(<MessageList {...initial} focusRequestId="second" />);
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      expect(scroll).toHaveBeenCalledWith({ index: 20, viewPosition: 0.5, animated: false });
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('clears the bottom button when returning to a fresh tail list without a scroll event', () => {
    jest.useFakeTimers();
    try {
      const history = loadedHistory(80);
      const onJumpToTail = jest.fn();
      const initial = props({
        messages: history,
        anchored: true,
        hasMoreNewer: true,
        focusMessageId: history[20].id,
        onJumpToTail,
      });
      jest.spyOn(FlatList.prototype, 'scrollToIndex').mockImplementation(() => {});
      const offset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
      const event = (y: number) => ({
        nativeEvent: {
          contentOffset: { y },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 6000 },
        },
      });
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      act(() => {
        jest.advanceTimersByTime(300);
      });
      const previousList = list.root.findByType(FlatList).instance;
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1200));
      });
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1100));
      });
      act(() => {
        list.root.findByType(IconButton).props.onPress();
      });
      expect(onJumpToTail).toHaveBeenCalledTimes(1);
      act(() => {
        list.update(
          <MessageList
            {...initial}
            anchored={false}
            hasMoreNewer={false}
            focusMessageId={undefined}
            tailJumpVersion={1}
          />,
        );
      });
      act(() => {
        jest.advanceTimersByTime(20);
      });
      expect(list.root.findByType(FlatList).instance).not.toBe(previousList);
      expect(offset).toHaveBeenCalledWith({ offset: 0, animated: false });
      expect(visibleScrollButtons(list)).toHaveLength(0);
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1200));
      });
      expect(visibleScrollButtons(list)).toHaveLength(0);
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1100));
      });
      expect(visibleScrollButtons(list)).toHaveLength(1);
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it('updates the bottom button from the final settled position without another scroll tick', () => {
    const offset = jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
    const event = (y: number) => ({
      nativeEvent: {
        contentOffset: { y },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 6000 },
      },
    });
    act(() => {
      list = create(<MessageList {...props({ messages: loadedHistory(80) })} />);
    });
    act(() => {
      list.root.findByType(FlatList).props.onScroll(event(1200));
    });
    act(() => {
      list.root.findByType(FlatList).props.onScroll(event(1100));
    });
    act(() => {
      list.root.findByType(IconButton).props.onPress();
    });
    expect(offset).toHaveBeenCalledWith({ offset: 0, animated: true });
    expect(visibleScrollButtons(list)).toHaveLength(1);
    act(() => {
      list.root.findByType(FlatList).props.onMomentumScrollEnd(event(0));
    });
    expect(visibleScrollButtons(list)).toHaveLength(0);
  });

  it('shows the bottom control only while returning toward newer messages', () => {
    const event = (y: number) => ({
      nativeEvent: {
        contentOffset: { y },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 6000 },
      },
    });
    act(() => {
      list = create(<MessageList {...props({ messages: loadedHistory(80) })} />);
    });
    const scroll = (y: number) =>
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(y));
      });
    scroll(1200);
    expect(visibleScrollButtons(list)).toHaveLength(0);
    scroll(1176);
    expect(visibleScrollButtons(list)).toHaveLength(1);
    scroll(1152);
    scroll(1176);
    expect(visibleScrollButtons(list)).toHaveLength(0);
    scroll(1200);
    expect(visibleScrollButtons(list)).toHaveLength(0);
    scroll(1100);
    expect(visibleScrollButtons(list)).toHaveLength(1);
    scroll(300);
    expect(visibleScrollButtons(list)).toHaveLength(0);
  });

  it('does not reveal the bottom control while a send scrolls automatically', () => {
    jest.useFakeTimers();
    try {
      jest.spyOn(FlatList.prototype, 'scrollToOffset').mockImplementation(() => {});
      const initial = props({ messages: loadedHistory(80) });
      const event = (y: number) => ({
        nativeEvent: {
          contentOffset: { y },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 6000 },
        },
      });
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1200));
      });
      act(() => {
        list.update(<MessageList {...initial} pendingTailVersion={1} />);
      });
      act(() => {
        jest.advanceTimersByTime(20);
      });
      act(() => {
        list.root.findByType(FlatList).props.onMomentumScrollBegin();
      });
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1100));
      });
      expect(visibleScrollButtons(list)).toHaveLength(0);
      act(() => {
        list.root.findByType(FlatList).props.onScrollBeginDrag();
      });
      act(() => {
        list.root.findByType(FlatList).props.onScroll(event(1000));
      });
      expect(visibleScrollButtons(list)).toHaveLength(1);
    } finally {
      act(() => {
        list?.unmount();
      });
      jest.useRealTimers();
    }
  });

  it.each([
    [14, 0],
    [15, 1],
  ])('renders %i unread messages with %i divider', (unreadCount, dividerCount) => {
    const history = loadedHistory(unreadCount);
    const firstUnread = history[0];
    const initial = props({
      messages: history,
      firstUnreadId: firstUnread.id,
      firstUnreadOrderAt: firstUnread.orderAt,
      unreadCount,
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const flatList = list.root.findByType(FlatList).props;
    const index = flatList.data.get(firstUnread.id);
    act(() => {
      row = create(flatList.renderItem({ item: flatList.data[index], index }));
    });
    expect(
      row.root.findAll(
        (node) => typeof node.type === 'function' && node.type.name === 'UnreadDivider',
      ),
    ).toHaveLength(dividerCount);
  });

  it.each(['light', 'dark'])(
    'shows only the unread action at the live tail in %s mode',
    (preference) => {
      mockPreference = preference;
      const initial = props({
        firstUnreadId: 'older-unread',
        firstUnreadOrderAt: message.orderAt - 1000,
        unreadCount: 60,
      });
      act(() => {
        list = create(<MessageList {...initial} />);
      });
      expect(visibleScrollButtons(list)).toHaveLength(1);
      expect(visibleScrollButtons(list)[0].props.accessibilityLabel).toBe('chat.scroll_to_unread');
      expect(
        list.root.findAllByProps({ accessibilityLabel: 'chat.scroll_to_latest' }),
      ).toHaveLength(0);
      act(() => {
        visibleScrollButtons(list)[0].props.onPress();
      });
      expect(initial.onFocusAnchor).toHaveBeenCalledWith({
        id: 'older-unread',
        orderAt: message.orderAt - 1000,
      });
    },
  );

  it('pins the loaded unread action until its divider becomes visible', () => {
    const history = loadedHistory(80);
    const initial = props({
      messages: history,
      firstUnreadId: history[0].id,
      firstUnreadOrderAt: history[0].orderAt,
      unreadCount: 80,
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    const flatList = () => list.root.findByType(FlatList);
    const visible = (index: number) =>
      act(() => {
        flatList().props.onViewableItemsChanged({
          viewableItems: [{ index, item: flatList().props.data[index], isViewable: true }],
        });
      });
    visible(0);
    expect(visibleScrollButtons(list)).toHaveLength(1);
    expect(visibleScrollButtons(list)[0].props.accessibilityLabel).toBe('chat.scroll_to_unread');
    act(() => {
      flatList().props.onScroll({
        nativeEvent: {
          contentOffset: { y: 1200 },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 6000 },
        },
      });
    });
    visible(history.length - 1);
    expect(visibleScrollButtons(list)).toHaveLength(0);
  });

  it('keeps unread navigation ahead of staged arrivals and restores the latest action afterward', () => {
    const history = loadedHistory(80).map((row) => ({ ...row, senderPubkey: 'peer' }));
    const initial = props({
      messages: history,
      firstUnreadId: 'older-unread',
      firstUnreadOrderAt: history[0].orderAt - 1000,
      unreadCount: 60,
    });
    const event = (y: number) => ({
      nativeEvent: {
        contentOffset: { y },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 6000 },
      },
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    act(() => {
      list.root.findByType(FlatList).props.onScroll(event(1200));
    });
    const newest = history[history.length - 1];
    const messages = [...history, { ...newest, id: 'incoming', orderAt: newest.orderAt + 1000 }];
    act(() => {
      list.update(<MessageList {...initial} messages={messages} />);
    });
    act(() => {
      list.root.findByType(FlatList).props.onScroll(event(1600));
    });
    expect(visibleScrollButtons(list)).toHaveLength(1);
    expect(visibleScrollButtons(list)[0].props.accessibilityLabel).toBe('chat.scroll_to_unread');
    act(() => {
      visibleScrollButtons(list)[0].props.onPress();
    });
    expect(initial.onFocusAnchor).toHaveBeenCalledWith({
      id: 'older-unread',
      orderAt: history[0].orderAt - 1000,
    });
    expect(initial.onJumpToTail).not.toHaveBeenCalled();
    act(() => {
      list.update(<MessageList {...initial} messages={messages} firstUnreadId={null} />);
    });
    expect(visibleScrollButtons(list)).toHaveLength(1);
    expect(visibleScrollButtons(list)[0].props).toMatchObject({
      accessibilityLabel: 'chat.scroll_to_latest',
      variant: 'floating',
    });
  });

  it('keeps the bottom control visible for arrivals while scrolling toward older messages', () => {
    const history = loadedHistory(80).map((row) => ({ ...row, senderPubkey: 'peer' }));
    const initial = props({ messages: history });
    const event = (y: number) => ({
      nativeEvent: {
        contentOffset: { y },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 6000 },
      },
    });
    act(() => {
      list = create(<MessageList {...initial} />);
    });
    act(() => {
      list.root.findByType(FlatList).props.onScroll(event(1200));
    });
    const newest = history[history.length - 1];
    act(() => {
      list.update(
        <MessageList
          {...initial}
          messages={[...history, { ...newest, id: 'incoming', orderAt: newest.orderAt + 1000 }]}
        />,
      );
    });
    expect(visibleScrollButtons(list)).toHaveLength(1);
    act(() => {
      list.root.findByType(FlatList).props.onScroll(event(1600));
    });
    expect(visibleScrollButtons(list)).toHaveLength(1);
  });

  it('keeps a same-day pagination boundary capsule-free', () => {
    act(() => {
      list = create(
        <MessageList
          {...props({
            hasMore: true,
            oldestBoundary: { createdAt: createdAt - 60, senderPubkey: 'self' },
          })}
        />,
      );
    });
    expect(renderOldestRow()).toHaveLength(0);
  });
});

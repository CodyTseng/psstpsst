import { StyleSheet, View } from 'react-native';
import { BUBBLE_MAX_WIDTH } from '../bubble-layout';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { BubbleBody } from '../BubbleBody';
import { MessageBubble } from '../MessageBubble';
import { impact } from '@/lib/haptics';
import { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { State } from 'react-native-gesture-handler';

const mockBodyMount = jest.fn();
const mockBodyUnmount = jest.fn();
const mockPanHandlers: Record<string, (...args: any[]) => void> = {};
const mockPanCreated = jest.fn();
const mockLongPressHandlers: Record<string, (...args: any[]) => void> = {};
const mockScheduleOnRN = jest.fn((fn: Function, ...args: unknown[]) => fn(...args));

jest.mock('../BubbleBody', () => ({
  BubbleBody: () => {
    const React = jest.requireActual('react');
    React.useEffect(() => {
      mockBodyMount();
      return mockBodyUnmount;
    }, []);
    return null;
  },
}));
jest.mock('../ReactionsRow', () => ({ ReactionsRow: () => null }));
jest.mock('../attachment-layout', () => ({ ATTACHMENT_FAILURE_TARGET_SIZE: 32 }));
jest.mock('../bubble-layout', () => ({
  ...jest.requireActual('../bubble-layout'),
  BUBBLE_MAX_WIDTH: '80%',
  BUBBLE_PADDING_VERTICAL: 6,
  BUBBLE_ROW_PADDING_HORIZONTAL: 16,
}));
jest.mock('@/components/common/SelectionDot', () => ({ SelectionDot: () => null }));
jest.mock('@/components/common/Avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/common/AppButton', () => ({
  AppButton: ({ iconLeft }: { iconLeft?: React.ReactNode }) => iconLeft ?? null,
}));
jest.mock(
  '@solar-icons/react-native/category/arrows-action/Linear/Reply',
  () => ({ Reply: () => null }),
  { virtual: true },
);
jest.mock('@/lib/haptics', () => ({ impact: jest.fn() }));
jest.mock('@/lib/platform', () => ({ IS_ELECTRON: false }));
jest.mock('@/i18n/direction', () => ({
  useIsRTL: () => false,
  useDirectionalIconStyle: () => undefined,
}));
jest.mock('@/theme', () => ({
  spacing: { xs: 4, sm: 8 },
  typography: { caption: { lineHeight: 18 }, message: { lineHeight: 22 } },
  useThemeColors: () => ({}),
}));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (...args: [Function, ...unknown[]]) => mockScheduleOnRN(...args),
}));
jest.mock('react-native-gesture-handler', () => {
  function gesture(pan = false, longPress = false) {
    const g: Record<string, Function> = {};
    for (const name of [
      'enabled',
      'hitSlop',
      'activeOffsetX',
      'failOffsetY',
      'minDuration',
      'onStart',
      'onUpdate',
      'onEnd',
      'onFinalize',
    ]) {
      g[name] = (value: any) => {
        if (pan && name.startsWith('on')) mockPanHandlers[name] = value;
        if (longPress && name.startsWith('on')) mockLongPressHandlers[name] = value;
        return g;
      };
    }
    return g;
  }
  return {
    State: { BEGAN: 2, ACTIVE: 4 },
    GestureDetector: ({ children }: any) => children,
    Gesture: {
      Pan: () => {
        mockPanCreated();
        return gesture(true);
      },
      LongPress: () => gesture(false, true),
      Tap: () => gesture(),
      Simultaneous: (...args: any[]) => args,
    },
  };
});
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View },
    Easing: { bezier: () => undefined },
    Extrapolation: { CLAMP: 'clamp' },
    ReduceMotion: { System: 'system', Never: 'never' },
    FadeIn: { duration: () => undefined },
    useReducedMotion: () => false,
    useSharedValue: jest.fn(
      (initial: any) =>
        React.useState(() => {
          let value = initial;
          return {
            get: () => value,
            set: (next: any) => {
              value = next;
            },
          };
        })[0],
    ),
    useAnimatedStyle: jest.fn(() => ({})),
    interpolate: () => 0,
    interpolateColor: () => '',
    withTiming: (value: any) => value,
    withDelay: (_delay: number, value: any) => value,
    withSpring: (value: any, _config: any, done: Function) => {
      done(true);
      return value;
    },
  };
});

it('allocates dormant decorations only when used and preserves the message body', () => {
  const props = {
    content: 'hello',
    isSelf: false,
    createdAt: 0,
    orderAt: 0,
    reactions: [],
    onTapReaction: jest.fn(),
    onSwipeReply: jest.fn(),
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<MessageBubble {...props} />);
  });
  const count = (name: string) =>
    renderer.root.findAll((node) => typeof node.type === 'function' && node.type.name === name)
      .length;
  expect(count('SwipeReplyDecorations')).toBe(0);
  expect(count('MessageHighlight')).toBe(0);
  expect(useAnimatedStyle).toHaveBeenCalledTimes(1);
  expect(useSharedValue).toHaveBeenCalledTimes(1);
  act(() => mockPanHandlers.onFinalize({ oldState: State.BEGAN }, false));
  expect(mockScheduleOnRN).not.toHaveBeenCalled();
  act(() => mockPanHandlers.onStart());
  expect(count('SwipeReplyDecorations')).toBe(1);
  expect(mockPanCreated).toHaveBeenCalledTimes(1);
  act(() => mockPanHandlers.onUpdate({ translationX: 100 }));
  act(() => mockPanHandlers.onUpdate({ translationX: 110 }));
  expect(impact).not.toHaveBeenCalled();
  act(() => mockPanHandlers.onUpdate({ translationX: -100 }));
  expect(impact).toHaveBeenCalledTimes(1);
  act(() => mockPanHandlers.onEnd({ velocityX: 0 }));
  expect(props.onSwipeReply).toHaveBeenCalledTimes(1);
  expect(count('SwipeReplyDecorations')).toBe(0);
  act(() => mockPanHandlers.onStart());
  act(() => mockPanHandlers.onFinalize({ oldState: State.ACTIVE }, false));
  expect(count('SwipeReplyDecorations')).toBe(0);
  act(() => renderer.update(<MessageBubble {...props} highlighted highlightTick={1} />));
  expect(count('MessageHighlight')).toBe(1);
  act(() => renderer.update(<MessageBubble {...props} highlighted={false} />));
  expect(count('MessageHighlight')).toBe(0);
  const selectionStyle = { transform: [{ translateX: 32 }] };
  const shiftedNodeCount = () =>
    renderer.root.findAll(
      (node) => Array.isArray(node.props.style) && node.props.style.includes(selectionStyle),
    ).length;
  act(() =>
    renderer.update(
      <MessageBubble {...props} selectionMode selectionShiftStyle={selectionStyle} />,
    ),
  );
  const messageOnlyShiftedNodes = shiftedNodeCount();
  act(() =>
    renderer.update(
      <MessageBubble
        {...props}
        selectionMode
        selected
        selectionShiftStyle={selectionStyle}
        groupSenderPubkey="group-sender"
        groupSenderName="Group sender"
        showGroupSenderName
        showGroupSenderAvatar
      />,
    ),
  );
  expect(shiftedNodeCount()).toBe(messageOnlyShiftedNodes);
  const selectionOverlay = renderer.root.find(
    (node) => typeof node.type === 'function' && node.type.name === 'SelectedMessageOverlay',
  );
  expect(selectionOverlay.props.topInset).toBe(22);
  expect(mockBodyMount).toHaveBeenCalledTimes(1);
  expect(mockBodyUnmount).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  expect(mockBodyUnmount).toHaveBeenCalledTimes(1);
});

it('lets standalone emoji messages use the full row width', () => {
  const props = {
    content: '😀😀',
    isSelf: false,
    createdAt: 0,
    orderAt: 0,
    reactions: [],
    onTapReaction: jest.fn(),
    presentation: {
      shortEmoji: { content: '😀😀', count: 2, emojis: ['😀', '😀'] },
      shortCustomEmojis: null,
    } as never,
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<MessageBubble {...props} />);
  });
  const messageCluster = renderer.root.find(
    (node) =>
      Array.isArray(node.props.style) &&
      node.props.style.some((style: { alignSelf?: string }) => style?.alignSelf === 'flex-start') &&
      node.props.style.some((style: { maxWidth?: string }) => style?.maxWidth === '100%'),
  );
  expect(messageCluster).toBeDefined();
  act(() => renderer.unmount());
});

it.each(
  ['text', 'emoji', 'custom-emoji', 'attachment'].flatMap((kind) =>
    [false, true].flatMap((isSelf) => [false, true].map((group) => ({ kind, isSelf, group }))),
  ),
)(
  'caps a quoted $kind without restricting action bounds (own: $isSelf, group: $group)',
  ({ kind, isSelf, group }) => {
    const props = {
      content: kind === 'text' ? 'Hello' : '😀',
      isSelf,
      createdAt: 0,
      orderAt: 0,
      groupSenderPubkey: group && !isSelf ? 'sender' : undefined,
      reactions: [],
      onTapReaction: jest.fn(),
      replyTo: {
        senderPubkey: 'sender',
        senderDisplayName: 'Cody',
        contentPreview: 'A long quoted message. '.repeat(50),
      },
      attachment:
        kind === 'attachment'
          ? ({ mime: 'image/png', url: 'https://example.com/image.png' } as never)
          : undefined,
      presentation: {
        shortEmoji: kind === 'emoji' ? { emojis: ['😀'] } : null,
        shortCustomEmojis:
          kind === 'custom-emoji'
            ? [{ shortcode: 'cat', url: 'https://example.com/cat.gif' }]
            : null,
      } as never,
    };
    let renderer!: ReactTestRenderer;
    try {
      act(() => {
        renderer = create(<MessageBubble {...props} />);
      });
      const cluster = renderer.root
        .findAllByType(View)
        .find(
          (node) =>
            Array.isArray(node.props.style) &&
            node.props.collapsable === false &&
            StyleSheet.flatten(node.props.style)?.alignSelf ===
              (isSelf ? 'flex-end' : 'flex-start'),
        );
      expect(cluster).toBeDefined();
      expect(StyleSheet.flatten(cluster!.props.style).maxWidth).toBe(
        kind === 'text' ? BUBBLE_MAX_WIDTH : '100%',
      );
      const row = renderer.root.findAllByType(View).find((node) => !!node.props.onLayout)!;
      act(() => {
        row.props.onLayout({ nativeEvent: { layout: { width: 360 } } });
      });
      const layout = renderer.root.findByType(BubbleBody).props.layout;
      const rowWidth = 360 - 32 - (group && !isSelf ? 42 : 0);
      expect(layout.quoteMaxWidth).toBeCloseTo((rowWidth * parseFloat(BUBBLE_MAX_WIDTH)) / 100);
      expect(layout.attachmentMaxWidth).toBe(rowWidth - 32);
    } finally {
      act(() => renderer?.unmount());
    }
  },
);

it('captures the original row constraints for a lifted attachment copy', () => {
  const onLongPress = jest.fn();
  let renderer!: ReactTestRenderer;
  try {
    act(() => {
      renderer = create(
        <MessageBubble
          content=""
          isSelf={false}
          createdAt={0}
          orderAt={0}
          reactions={[]}
          onTapReaction={() => {}}
          onLongPress={onLongPress}
          attachment={{ mime: 'image/png', url: 'https://example.com/image.png' } as never}
          groupSenderPubkey="sender"
        />,
      );
    });
    const row = renderer.root.findAllByType(View).find((node) => !!node.props.onLayout)!;
    act(() => {
      row.props.onLayout({ nativeEvent: { layout: { width: 390 } } });
    });
    const sourceLayout = renderer.root.findByType(BubbleBody).props.layout;
    for (const node of renderer.root.findAll((node) =>
      jest.isMockFunction(node.instance?.measureInWindow),
    )) {
      node.instance.measureInWindow.mockImplementation((callback: Function) =>
        callback(0, 0, 284, 200),
      );
    }
    act(() => {
      mockLongPressHandlers.onStart();
    });
    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress.mock.calls[0][0].layout).toBe(sourceLayout);
  } finally {
    act(() => renderer?.unmount());
  }
});

it('reports only the bubble height with the reactions below it as the offset', () => {
  const report = jest.fn();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <MessageBubble
        content="Timed"
        isSelf={false}
        createdAt={0}
        orderAt={0}
        reactions={[]}
        onTapReaction={jest.fn()}
        rumorId="timed"
        onBodyFrame={report}
      />,
    );
  });
  const measured = renderer.root
    .findAllByType(View)
    .filter((node) => node.props.collapsable === false && node.props.onLayout);
  expect(measured).toHaveLength(2);
  act(() => {
    measured[0].props.onLayout({ nativeEvent: { layout: { height: 120 } } });
  });
  expect(report).not.toHaveBeenCalled();
  act(() => {
    measured[1].props.onLayout({ nativeEvent: { layout: { height: 100 } } });
  });
  expect(report).toHaveBeenLastCalledWith('timed', { y: 20, height: 100 });
  act(() => renderer.unmount());
  expect(report).toHaveBeenLastCalledWith('timed', null);
});

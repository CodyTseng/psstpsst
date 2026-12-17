import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FlatList, ScrollView, StyleSheet, View } from 'react-native';

import * as platform from '@/lib/platform';
import { PageScrollView } from '../PageScrollView';
import { HeaderFadeHeight } from '../scroll-indicator';

jest.unmock('../AnimatedPageScroll');

const mockOffset = { value: 0 };
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual('react');
  const { ScrollView, View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { ScrollView, View },
    useAnimatedProps: (read: () => unknown) => read(),
    useAnimatedStyle: (read: () => unknown) => read(),
    useAnimatedReaction: jest.fn(),
    useScrollOffset: () => mockOffset,
    useAnimatedRef: () => jest.fn(),
    useSharedValue: (value: number) =>
      useRef({
        value,
        set(next: number) {
          this.value = next;
        },
      }).current,
  };
});
jest.mock('@/theme', () => ({
  ...jest.requireActual('@/theme/spacing'),
  useThemeColors: () => ({ textMuted: '#808080' }),
}));

let renderer: ReactTestRenderer;
function thumb() {
  const indicator = renderer.root
    .findAllByType(View)
    .find((node) => node.props.pointerEvents === 'none' && node.props.accessible === false);
  return StyleSheet.flatten(indicator!.props.style);
}

afterEach(() => {
  act(() => renderer?.unmount());
  mockOffset.value = 0;
  jest.restoreAllMocks();
});

it('insets only the iOS indicator and preserves pull-to-refresh', () => {
  jest.replaceProperty(platform, 'IS_IOS', true);
  jest.replaceProperty(platform, 'IS_ANDROID', false);
  const onRefresh = jest.fn();
  act(() => {
    renderer = create(
      <HeaderFadeHeight.Provider value={116}>
        <PageScrollView
          contentContainerStyle={{ paddingTop: 100 }}
          onRefresh={onRefresh}
          refreshing
        />
      </HeaderFadeHeight.Provider>,
    );
  });
  const props = renderer.root.findByType(ScrollView).props;
  expect(props.scrollIndicatorInsets.top).toBe(120);
  expect(props.contentContainerStyle).toEqual({ paddingTop: 100 });
  expect(props.refreshControl.props).toMatchObject({ refreshing: true, onRefresh });
});

it('keeps the Android thumb in the clear portion of an inverted conversation', () => {
  jest.replaceProperty(platform, 'IS_IOS', false);
  jest.replaceProperty(platform, 'IS_ANDROID', true);
  const onLayout = jest.fn();
  const onContentSizeChange = jest.fn();
  const page = () => (
    <HeaderFadeHeight.Provider value={108}>
      <PageScrollView
        timeline={{ top: 100, bottom: 84 }}
        onLayout={onLayout}
        onContentSizeChange={onContentSizeChange}
      />
    </HeaderFadeHeight.Provider>
  );
  act(() => {
    renderer = create(page());
  });
  const props = renderer.root.findByType(ScrollView).props;
  expect(props.showsVerticalScrollIndicator).toBe(false);
  act(() => {
    props.onLayout({ nativeEvent: { layout: { height: 400 } } });
    props.onContentSizeChange(300, 1000);
    renderer.update(page());
  });
  expect(onLayout).toHaveBeenCalledTimes(1);
  expect(onContentSizeChange).toHaveBeenCalledWith(300, 1000);
  expect(thumb()).toMatchObject({ height: 80, transform: [{ translateY: 232 }] });
  mockOffset.value = 600;
  act(() => renderer.update(page()));
  expect(thumb().transform).toEqual([{ translateY: 112 }]);
});

it('updates the Android thumb every frame while sampling ordinary message list work', () => {
  jest.replaceProperty(platform, 'IS_IOS', false);
  jest.replaceProperty(platform, 'IS_ANDROID', true);
  const onScroll = jest.fn();
  const page = (interval: number) => (
    <PageScrollView
      timeline={{ top: 100, bottom: 84 }}
      scrollEventThrottle={interval}
      onScroll={onScroll}
    />
  );
  act(() => {
    renderer = create(page(64));
  });
  const scroll = () => renderer.root.findByType(ScrollView).props;
  expect(scroll().scrollEventThrottle).toBe(16);
  const move = (timeStamp: number, y: number, content = 1000, viewport = 400) =>
    scroll().onScroll({
      timeStamp,
      nativeEvent: {
        contentOffset: { y },
        contentSize: { height: content },
        layoutMeasurement: { height: viewport },
      },
    });
  for (const time of [0, 16, 32, 48, 64]) move(time, time + 10);
  expect(onScroll.mock.calls.map(([event]) => event.timeStamp)).toEqual([0, 64]);

  // Preserve both edges and position corrections after loading or resizing.
  move(72, 600);
  move(80, 0);
  move(88, 20, 1020);
  move(96, 20, 1020, 380);
  expect(onScroll).toHaveBeenCalledTimes(6);

  // Timed messages already require every event.
  act(() => renderer.update(page(16)));
  expect(scroll().scrollEventThrottle).toBe(16);
  expect(scroll().onScroll).toBe(onScroll);
});

it.each(['onScrollEndDrag', 'onMomentumScrollEnd'] as const)(
  'updates visible Android messages before %s without duplicating the last sample',
  (end) => {
    jest.replaceProperty(platform, 'IS_IOS', false);
    jest.replaceProperty(platform, 'IS_ANDROID', true);
    let visible: number[] = [];
    const settled = jest.fn(() => visible);
    const onScroll = jest.fn();
    act(() => {
      renderer = create(
        <FlatList
          inverted
          data={[0, 1, 2, 3, 4, 5, 6, 7]}
          renderItem={() => <View />}
          getItemLayout={(_, index) => ({ index, length: 200, offset: index * 200 })}
          viewabilityConfig={{ itemVisiblePercentThreshold: 1 }}
          onViewableItemsChanged={({ viewableItems }) => {
            visible = viewableItems.map(({ item }) => item);
          }}
          scrollEventThrottle={64}
          onScroll={onScroll}
          onScrollEndDrag={settled}
          onMomentumScrollEnd={settled}
          renderScrollComponent={(props) => (
            <PageScrollView {...props} timeline={{ top: 100, bottom: 84 }} />
          )}
        />,
      );
    });
    const scroll = () => renderer.root.findByType(ScrollView).props;
    const layoutMeasurement = { width: 300, height: 600 };
    const event = (timeStamp: number, y: number) => ({
      timeStamp,
      nativeEvent: {
        contentOffset: { x: 0, y },
        contentSize: { width: 300, height: 1600 },
        layoutMeasurement,
      },
    });
    act(() => {
      scroll().onLayout({ nativeEvent: { layout: layoutMeasurement } });
      scroll().onContentSizeChange(300, 1600);
      scroll().onScroll(event(200, 200));
      scroll().onScroll(event(233, 400));
    });
    expect(visible).toEqual([1, 2, 3]);
    act(() => {
      scroll()[end](event(233, 400));
    });
    expect(settled.mock.results[0].value).toEqual([2, 3, 4]);
    expect(onScroll).toHaveBeenCalledTimes(2);
    act(() => {
      scroll().onScroll(event(320, 600));
      scroll()[end](event(330, 600));
    });
    expect(settled).toHaveBeenCalledTimes(2);
    expect(onScroll).toHaveBeenCalledTimes(3);
  },
);

it.each(['ios', 'android'])('clears the pinned month on the inverted %s album', (os) => {
  jest.replaceProperty(platform, 'IS_IOS', os === 'ios');
  jest.replaceProperty(platform, 'IS_ANDROID', os === 'android');
  const album = (month: number) => (
    <HeaderFadeHeight.Provider value={108}>
      <FlatList
        inverted
        data={['photo']}
        renderItem={() => <View />}
        renderScrollComponent={(props) => (
          <PageScrollView {...props} timeline={{ top: 100 + month, bottom: 0 }} />
        )}
      />
    </HeaderFadeHeight.Provider>
  );
  act(() => {
    renderer = create(album(0));
  });
  const scroll = () => renderer.root.findByType(ScrollView).props;
  if (os === 'ios') {
    expect(scroll().animatedProps.scrollIndicatorInsets).toMatchObject({ top: 0, bottom: 112 });
    act(() => renderer.update(album(32)));
    expect(scroll().animatedProps.scrollIndicatorInsets).toMatchObject({ top: 0, bottom: 136 });
  } else {
    act(() => {
      scroll().onLayout({ nativeEvent: { layout: { width: 300, height: 400 } } });
      scroll().onContentSizeChange(300, 1000);
      renderer.update(album(32));
    });
    expect(thumb().transform[0].translateY + thumb().height).toBeCloseTo(400);
    mockOffset.value = 600;
    act(() => renderer.update(album(32)));
    expect(thumb().transform[0].translateY).toBe(136);
  }
});

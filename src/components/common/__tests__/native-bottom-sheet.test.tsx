import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { FlatList, Modal, ScrollView, Text, View } from 'react-native';

import { BottomSheetSurface } from '../BottomSheetSurface.ios';

jest.mock('@/theme/floating-separator', () => ({ useFloatingSeparatorColor: () => 'separator' }));
jest.mock('react-native-reanimated', () => {
  const animation = {
    duration: () => animation,
    delay: () => animation,
    easing: () => animation,
    reduceMotion: () => animation,
  };
  return {
    __esModule: true,
    default: {
      View: jest.requireActual('react-native').View,
      createAnimatedComponent: (node: unknown) => node,
    },
    LayoutAnimationConfig: ({ children }: { children: React.ReactNode }) => children,
    FadeIn: animation,
    FadeOut: animation,
    Easing: { bezier: jest.fn() },
    ReduceMotion: { System: 'system' },
  };
});
jest.mock('../Toast', () => ({ Toast: () => null }));
jest.mock('../SheetHeader', () => ({ SheetHeader: () => null }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaProvider: View, SafeAreaView: View };
});
jest.mock('@/theme', () => ({
  ThemeColorsContext: jest.requireActual('react').createContext(null),
  useThemeColors: () => ({ insetFill: '#0001' }),
  useEffectiveColorScheme: () => 'light',
  spacing: { lg: 16, xl: 24 },
}));
jest.mock('expo-modules-core', () => ({
  requireOptionalNativeModule: () => ({}),
  requireNativeViewManager: () => 'SheetPresentation',
}));

let tree: ReactTestRenderer;
const sheetEdges = () =>
  tree.root
    .findByType(Modal)
    .findAllByType(View)
    .find((v) => v.props.edges)!.props.edges;
afterEach(() => act(() => tree.unmount()));

it('fits the system sheet to its content and keeps the scroll view available at the top', () => {
  const onClose = jest.fn();
  const onOpened = jest.fn();
  void act(() => {
    tree = create(
      <BottomSheetSurface
        visible
        onClose={onClose}
        onOpened={onOpened}
        scrollStyle={{ maxHeight: 300 }}
      >
        <Text>Short action</Text>
      </BottomSheetSurface>,
    );
  });
  const modal = tree.root.findByType(Modal);
  expect(modal.props).toMatchObject({
    presentationStyle: 'pageSheet',
    backdropColor: 'transparent',
    allowSwipeDismissal: true,
  });
  void act(() => modal.props.onShow());
  expect(onOpened).toHaveBeenCalledTimes(1);
  const scroll = tree.root.findByType(ScrollView);
  expect(scroll.props.contentInsetAdjustmentBehavior).toBe('scrollableAxes');
  expect(sheetEdges()).not.toContain('bottom');
  expect(scroll.props.alwaysBounceVertical).toBe(true);
  expect(scroll.props.scrollEnabled).not.toBe(false);
  const height = () =>
    tree.root.findByProps({ pointerEvents: 'none', grabber: true }).props.contentHeight;
  void act(() => scroll.props.onContentSizeChange(300, 100));
  const compact = height();
  expect(compact).toBeGreaterThan(0);
  const presentation = tree.root.findByProps({ pointerEvents: 'none', grabber: true });
  for (const clearRail of [true, false, true]) {
    void act(() =>
      presentation.props.onInsetsChange({ nativeEvent: { keyboard: 0, bottom: 24, clearRail } }),
    );
    expect(height()).toBe(compact);
  }
  void act(() => scroll.props.onContentSizeChange(300, 900));
  expect(height() - compact).toBe(200);
  void act(() => modal.props.onRequestClose());
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('uses a single scroll owner for virtual and custom picker lists', () => {
  const listProps = {
    data: ['first'],
    renderItem: ({ item }: { item: string }) => <Text>{item}</Text>,
  };
  void act(() => {
    tree = create(<BottomSheetSurface visible onClose={jest.fn()} listProps={listProps} />);
  });
  const flat = tree.root.findByType(FlatList);
  expect(flat.props.contentInsetAdjustmentBehavior).toBe('scrollableAxes');
  expect(sheetEdges()).not.toContain('bottom');
  expect(flat.props.alwaysBounceVertical).toBe(true);
  expect(flat.findAllByType(ScrollView)).toHaveLength(1);
  expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
  void act(() => {
    tree.update(
      <BottomSheetSurface
        visible
        onClose={jest.fn()}
        cardHeight={410}
        fixedBody={
          <View>
            <FlatList {...listProps} />
          </View>
        }
      />,
    );
  });
  expect(tree.root.findAllByType(ScrollView)).toHaveLength(1);
  expect(sheetEdges()).toContain('bottom');
  expect(tree.root.findByProps({ pointerEvents: 'none', grabber: true }).props.contentHeight).toBe(
    410,
  );
  void act(() => {
    tree.update(
      <BottomSheetSurface
        visible
        onClose={jest.fn()}
        listProps={listProps}
        scrollOverlay={<Text>Switch</Text>}
      />,
    );
  });
  expect(sheetEdges()).not.toContain('bottom');
  expect(tree.root.findByType(FlatList).props.contentInsetAdjustmentBehavior).toBe('never');
});

it('keeps fixed actions inside the safe area and does not add keyboard clearance twice', () => {
  void act(() => {
    tree = create(
      <BottomSheetSurface visible onClose={jest.fn()} fixedFooter={<Text>Submit</Text>}>
        <Text>Body</Text>
      </BottomSheetSurface>,
    );
  });
  expect(sheetEdges()).toContain('bottom');
  expect(tree.root.findByType(ScrollView).props.contentInsetAdjustmentBehavior).toBe('never');
  void act(() =>
    tree.root
      .findByProps({ pointerEvents: 'none', grabber: true })
      .props.onInsetsChange({ nativeEvent: { keyboard: 284, bottom: 0, clearRail: false } }),
  );
  expect(sheetEdges()).not.toContain('bottom');
  expect(tree.root.findByType(ScrollView).props.contentInsetAdjustmentBehavior).toBe('never');
});

it('uses the full width below the rail and returns the inset to a floating picker', () => {
  const update = jest.fn();
  void act(() => {
    tree = create(
      <BottomSheetSurface
        visible
        onClose={jest.fn()}
        fixedBody={<View />}
        scrollOverlay={<Text>Switch</Text>}
        onScrollOverlayInsetChange={update}
      />,
    );
  });
  const presentation = tree.root.findByProps({ pointerEvents: 'none', grabber: true });
  void act(() => {
    presentation.props.onInsetsChange({
      nativeEvent: { keyboard: 0, bottom: 34, clearRail: true },
    });
  });
  expect(sheetEdges()).toEqual(['top']);
  expect(update).toHaveBeenLastCalledWith(34);
  void act(() => {
    presentation.props.onInsetsChange({
      nativeEvent: { keyboard: 260, bottom: 0, clearRail: false },
    });
  });
  expect(sheetEdges()).toEqual(['top', 'left', 'right']);
  expect(update).toHaveBeenLastCalledWith(0);
});

it('does not allow a swipe to skip an explicit decision', () => {
  const onClose = jest.fn();
  void act(() => {
    tree = create(<BottomSheetSurface visible onClose={onClose} dismissOnBackdropPress={false} />);
  });
  const modal = tree.root.findByType(Modal);
  expect(modal.props.allowSwipeDismissal).toBe(false);
  void act(() => modal.props.onRequestClose());
  expect(onClose).not.toHaveBeenCalled();
});

it('keeps the last height until the next step reports its body in both directions', () => {
  const step = (detail: boolean) => (
    <BottomSheetSurface
      visible
      title={detail ? 'Permissions' : 'Details'}
      stepKey={detail ? 'settings' : 'about'}
      onHeaderBack={detail ? jest.fn() : undefined}
      onClose={jest.fn()}
      fixedFooter={detail ? undefined : <Text>Menu actions</Text>}
    >
      <Text>Body</Text>
    </BottomSheetSurface>
  );
  const height = () =>
    tree.root.findByProps({ pointerEvents: 'none', grabber: true }).props.contentHeight;
  const measure = (h: number) =>
    void act(() => tree.root.findByType(ScrollView).props.onContentSizeChange(300, h));
  act(() => {
    tree = create(step(false));
  });
  const footer = tree.root
    .findAllByType(Text)
    .find((node) => node.props.children === 'Menu actions')!.parent!;
  void act(() => footer.props.onLayout({ nativeEvent: { layout: { height: 80 } } }));
  measure(180);
  const menu = height();
  expect(menu).toBe(16 + 180 + 80);
  act(() => tree.update(step(true)));
  expect(height()).toBe(menu);
  measure(100);
  expect(height()).toBe(116);
  act(() => tree.update(step(false)));
  expect(height()).toBe(116);
  measure(180);
  expect(height()).toBe(menu);
});

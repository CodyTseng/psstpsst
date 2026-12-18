import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Modal, View } from 'react-native';
import { BottomSheet } from '../BottomSheet';
import { BottomSheetSurface } from '../BottomSheetSurface';

jest.mock('../BottomSheetSurface', () => jest.requireActual('../BottomSheetSurface.tsx'));
jest.mock('react-native-gesture-handler', () => ({
  Gesture: jest.requireActual('react-native-gesture-handler').Gesture,
  GestureDetector: jest.requireActual('react-native').View,
  GestureHandlerRootView: jest.requireActual('react-native').View,
}));
jest.mock('react-native-reanimated', () => {
  const animation = {
    duration: () => animation,
    delay: () => animation,
    easing: () => animation,
    reduceMotion: () => animation,
  };
  const { View, ScrollView } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: { View, ScrollView, createAnimatedComponent: (node: unknown) => node },
    LayoutAnimationConfig: ({ children }: { children: React.ReactNode }) => children,
    FadeIn: animation,
    FadeOut: animation,
    LinearTransition: animation,
    Easing: { bezier: jest.fn(), out: jest.fn() },
    ReduceMotion: { System: 'system' },
    useSharedValue: (value: unknown) => ({ value, set: jest.fn() }),
    useAnimatedStyle: jest.fn(),
    useAnimatedScrollHandler: jest.fn(),
    withTiming: jest.fn(),
  };
});
jest.mock('react-native-keyboard-controller', () => ({
  useReanimatedKeyboardAnimation: () => ({ height: { value: 0 }, progress: { value: 0 } }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, right: 0, left: 0 }),
}));
jest.mock('@/i18n/direction', () => ({ useLanguageDirection: () => 'ltr' }));
jest.mock('../Toast', () => ({ Toast: () => null }));
jest.mock('../SheetHeader', () => ({ SheetHeader: () => null }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: object) => unknown) =>
    select({ accent: 'blue', preference: 'light' }),
}));

it('retains the back button during dismissal without allowing it to reopen the menu', () => {
  const back = jest.fn();
  const close = jest.fn();
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(<BottomSheet visible stepKey="child" onHeaderBack={back} onClose={close} />);
  });
  const surface = tree.root.findByType(BottomSheetSurface);
  expect(surface.props.onHeaderBack).toBe(back);
  act(() => tree.update(<BottomSheet visible={false} onClose={close} />));
  expect(surface.props.visible).toBe(false);
  expect(surface.props.stepKey).toBe('child');
  void act(() => surface.props.onHeaderBack());
  void act(() => tree.root.findByType(Modal).props.onRequestClose());
  expect(back).not.toHaveBeenCalled();
  void act(() => surface.props.onClosed());
  expect(tree.root.findAllByType(BottomSheetSurface)).toHaveLength(0);
  act(() => tree.unmount());
});

it('keeps the same modal and lets an overlay consume Back before the active step', () => {
  const back = jest.fn();
  const close = jest.fn();
  const overlay = jest.fn();
  const Content = () => null;
  let tree!: ReactTestRenderer;
  const render = (child: boolean, menu = false) => (
    <BottomSheet
      visible
      stepKey={child ? 'child' : 'root'}
      onHeaderBack={child ? back : undefined}
      modalOverlay={menu ? <View /> : null}
      onClose={menu ? overlay : close}
    >
      <Content />
    </BottomSheet>
  );
  act(() => {
    tree = create(render(false));
  });
  const modal = tree.root.findByType(Modal);
  const body = tree.root.findByType(Content);
  act(() => tree.update(render(true, true)));
  const childBody = tree.root.findByType(Content);
  expect(childBody).not.toBe(body);
  void act(() => modal.props.onRequestClose());
  expect(overlay).toHaveBeenCalledTimes(1);
  expect(back).not.toHaveBeenCalled();
  act(() => tree.update(render(true)));
  expect(tree.root.findByType(Content)).toBe(childBody);
  void act(() => modal.props.onRequestClose());
  expect(back).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
  act(() => tree.update(render(false)));
  void act(() => modal.props.onRequestClose());
  expect(close).toHaveBeenCalledTimes(1);
  act(() => tree.unmount());
});

it('focuses once on entering an input step and cancels a pending focus on Back', () => {
  jest.useFakeTimers();
  const focus = jest.fn();
  const input = { current: { focus } };
  const step = (editing: boolean) => (
    <BottomSheet
      visible
      stepKey={editing ? 'edit' : 'list'}
      onClose={jest.fn()}
      inputFocusRef={editing ? input : undefined}
    />
  );
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(step(false));
  });
  try {
    void act(() => tree.root.findByType(Modal).props.onShow());
    act(() => tree.update(step(true)));
    act(() => tree.update(step(false)));
    act(() => {
      jest.advanceTimersByTime(32);
    });
    expect(focus).not.toHaveBeenCalled();
    act(() => tree.update(step(true)));
    act(() => {
      jest.advanceTimersByTime(32);
    });
    act(() => tree.update(step(true)));
    act(() => {
      jest.advanceTimersByTime(32);
    });
    expect(focus).toHaveBeenCalledTimes(1);
  } finally {
    act(() => tree.unmount());
    jest.useRealTimers();
  }
});

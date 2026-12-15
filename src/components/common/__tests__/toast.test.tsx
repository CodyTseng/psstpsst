import { createElement, type ReactNode } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AccessibilityInfo, Platform, StyleSheet, type Text, View } from 'react-native';
import { Circle } from 'react-native-svg';

import { scheduleConversationDeletion } from '@/stores/conversation-deletion.store';
import { setRenderedPrimaryPaneWidth } from '@/stores/pane-layout.store';
import { showToast, useToastStore } from '@/stores/toast.store';
import { Toast } from '../Toast';
import { AppButton } from '../AppButton';
import { AppText } from '../AppText';
import { FloatingMaterial } from '../FloatingMaterial';
import { DangerCircle } from '@solar-icons/react-native/category/ui/Linear/DangerCircle';

let mockWidth = 1000;
let mockRTL = false;
let mockElectron = true;
let mockSafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
let mockKeyboard = { height: { value: 0 }, progress: { value: 0 } };
let mockReducedMotion = false;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: mockWidth, height: 800 }),
}));
jest.mock('@/i18n/direction', () => ({ useIsRTL: () => mockRTL }));
jest.mock('@/lib/platform', () => ({
  get IS_WEB() {
    return jest.requireActual('react-native').Platform.OS === 'web';
  },
  get IS_ELECTRON() {
    return mockElectron;
  },
}));
jest.mock('@/theme', () => ({
  uiDensity: { headerActionSize: 44 },
  radius: { lg: 16 },
  spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 },
  iconSize: { inline: 18 },
  iconStrokeWidth: { default: 1.5 },
  useSurfaceShadow: () => ({ boxShadow: '0 4px 12px #0003' }),
  useThemeColors: () => ({
    accent: '#34C759',
    border: '#C8C8C8',
    text: '#141414',
    danger: '#c00',
  }),
}));
jest.mock('../AppButton', () => ({ AppButton: 'AppButton' }));
jest.mock('../FloatingMaterial', () => ({ FloatingMaterial: 'FloatingMaterial' }));
jest.mock('@/theme/floating-material', () => ({
  useFloatingMaterialBackdropColor: () => '#FAFAFB',
}));
jest.mock('lucide-react-native/icons/undo-2', () => ({ __esModule: true, default: 'Undo2' }));
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: { seconds: string }) => (args ? `Deleting in ${args.seconds} s` : key),
    i18n: { language: 'en' },
  }),
}));
jest.mock('../AppText', () => ({ AppText: 'AppText' }));
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/DangerCircle',
  () => ({ DangerCircle: 'DangerCircle' }),
  { virtual: true },
);
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockSafeArea }));
jest.mock('react-native-keyboard-controller', () => ({
  useReanimatedKeyboardAnimation: () => mockKeyboard,
}));
jest.mock('react-native-worklets', () => ({ scheduleOnRN: jest.fn() }));
jest.mock('react-native-reanimated', () => {
  const React = jest.requireActual('react');
  return {
    __esModule: true,
    default: { View: 'AnimatedView', createAnimatedComponent: (component: unknown) => component },
    cancelAnimation: jest.fn(),
    Easing: {
      linear: 'linear',
      bezier: () => (value: number) => value,
      out: (value: unknown) => value,
      cubic: 'cubic',
    },
    ReduceMotion: { System: 'system' },
    useSharedValue: (value: number) =>
      React.useRef({
        value,
        get() {
          return this.value;
        },
        set(next: number) {
          this.value = next;
        },
      }).current,
    useReducedMotion: () => mockReducedMotion,
    useAnimatedProps: (callback: () => unknown) => callback(),
    useAnimatedStyle: (callback: () => unknown) => callback(),
    withTiming: jest.fn((value: number) => value),
  };
});

it('positions root and modal hosts together and matches the tab width through resize, RTL and narrow layout', () => {
  jest.useFakeTimers();
  mockSafeArea = { top: 0, bottom: 0, left: 12, right: 26 };
  setRenderedPrimaryPaneWidth(320);
  showToast('Saved', { target: 'detail' });
  let renderer!: ReactTestRenderer;
  const hosts = (
    <>
      <Toast />
      <Toast managesLifetime={false} />
    </>
  );
  act(() => {
    renderer = create(hosts);
  });
  const styles = () =>
    renderer.root
      .findAllByType('AnimatedView' as never)
      .map((host) => StyleSheet.flatten(host.props.style));
  const surfaces = () =>
    renderer.root.findAllByType(FloatingMaterial).map((material) => material.parent!.props.style);
  expect(surfaces()).toHaveLength(2);
  expect(styles()).toEqual([
    expect.objectContaining({ left: 320, right: 0, bottom: 62, paddingLeft: 16, paddingRight: 42 }),
    expect.objectContaining({ left: 320, right: 0, bottom: 62, paddingLeft: 16, paddingRight: 42 }),
  ]);
  expect(surfaces()[0]).toMatchObject({ width: '100%', maxWidth: 275, borderRadius: 16 });
  act(() => {
    setRenderedPrimaryPaneWidth(460);
  });
  expect(styles()[0].left).toBe(460);
  expect(surfaces()[0].maxWidth).toBe(384);
  mockRTL = true;
  act(() => {
    showToast('Saved', { target: 'primary' });
  });
  expect(styles()[0]).toMatchObject({ left: 540, right: 0, paddingLeft: 17, paddingRight: 42 });
  act(() => {
    setRenderedPrimaryPaneWidth(320);
  });
  expect(surfaces()[0].maxWidth).toBe(261);
  mockWidth = 400;
  act(() => {
    showToast('Saved', { target: 'detail' });
  });
  expect(styles()[0]).toMatchObject({ left: 0, right: 0, paddingLeft: 28, paddingRight: 42 });
  expect(surfaces()[0].maxWidth).toBe(330);
  mockWidth = 1000;
  act(() => {
    showToast('Global');
  });
  expect(styles()[0]).toMatchObject({ left: 0, right: 0 });
  expect(surfaces()[0].maxWidth).toBe(261);
  act(() => {
    renderer.unmount();
  });
  setRenderedPrimaryPaneWidth(null);
  mockSafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
  mockRTL = false;
  useToastStore.getState().hide();
  jest.useRealTimers();
});

it('uses the mobile tab offset and lifts the shared surface above the keyboard', () => {
  jest.useFakeTimers();
  mockElectron = false;
  mockWidth = 390;
  mockSafeArea = { top: 0, bottom: 34, left: 0, right: 0 };
  mockKeyboard = { height: { value: -250 }, progress: { value: 1 } };
  showToast('Copied');
  let renderer!: ReactTestRenderer;
  try {
    act(() => {
      renderer = create(<Toast />);
    });
    act(() => {
      renderer.update(<Toast />);
    });
    const host = renderer.root.findByType('AnimatedView' as never);
    expect(StyleSheet.flatten(host.props.style)).toMatchObject({
      bottom: 106,
      transform: [{ translateY: -216 }],
    });
    expect(renderer.root.findByType(FloatingMaterial).parent?.props.style.maxWidth).toBe(358);
  } finally {
    act(() => {
      renderer?.unmount();
    });
    mockElectron = true;
    mockWidth = 1000;
    mockSafeArea = { top: 0, bottom: 0, left: 0, right: 0 };
    mockKeyboard = { height: { value: 0 }, progress: { value: 0 } };
    useToastStore.getState().hide();
    jest.useRealTimers();
  }
});

it('keeps readable error feedback on the shared floating material above root and modal surfaces', () => {
  jest.useFakeTimers();
  showToast('Unable to save. Please try again.', { variant: 'error', target: 'primary' });
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <>
        <Toast />
        <Toast managesLifetime={false} />
      </>,
    );
  });
  const surfaces = renderer.root
    .findAllByType(View)
    .filter((node) => node.props.accessibilityRole === 'alert');
  expect(surfaces).toHaveLength(2);
  for (const surface of surfaces) {
    expect(surface.props.style).toMatchObject({
      width: '100%',
      maxWidth: 384,
      borderRadius: 16,
      boxShadow: '0 4px 12px #0003',
    });
    expect(surface.findByType(FloatingMaterial).props.cornerRadius).toBe(16);
    expect(surface.findByType(DangerCircle).props).toMatchObject({
      color: '#c00',
      style: { flexShrink: 0 },
    });
    expect(surface.findByType(AppText).props).toMatchObject({
      tone: 'danger',
      children: 'Unable to save. Please try again.',
    });
    expect(surface.findByType(AppText).props.numberOfLines).toBeUndefined();
  }
  const timing = jest.requireMock('react-native-reanimated').withTiming;
  timing.mockClear();
  act(() => {
    jest.advanceTimersByTime(2000);
  });
  expect(timing).not.toHaveBeenCalled();
  expect(useToastStore.getState().message).toBe('Unable to save. Please try again.');
  act(() => {
    jest.advanceTimersByTime(2500);
  });
  expect(timing).toHaveBeenCalledWith(0, expect.any(Object), expect.any(Function));
  act(() => {
    showToast('Saved');
  });
  expect(
    renderer.root.findAllByType(View).filter((node) => node.props.accessibilityRole === 'alert'),
  ).toHaveLength(0);
  expect(renderer.root.findAllByType(DangerCircle)).toHaveLength(0);
  act(() => renderer.unmount());
  useToastStore.getState().hide();
  jest.useRealTimers();
});

it('counts down in the bottom toast and lets the trailing button undo despite an ordinary toast', () => {
  jest.useFakeTimers();
  const announce = jest
    .spyOn(AccessibilityInfo, 'announceForAccessibility')
    .mockImplementation(() => {});
  mockRTL = false;
  mockWidth = 320;
  const timing = jest.requireMock('react-native-reanimated').withTiming;
  timing.mockClear();
  const commit = jest.fn(async () => 5000);
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<Toast />);
    scheduleConversationDeletion('account', 'undo', { commit, onError: jest.fn() });
  });
  const texts = () => renderer.root.findAllByType(AppText).map((node) => node.props.children);
  const material = renderer.root.findByType(FloatingMaterial);
  const bottom = () =>
    StyleSheet.flatten(renderer.root.findByType('AnimatedView' as never).props.style).bottom;
  expect(material.props.cornerRadius).toBe(16);
  expect(material.parent?.props.style).toMatchObject({
    width: '100%',
    maxWidth: 288,
    minHeight: 44,
    paddingStart: 10,
    paddingEnd: 16,
  });
  expect(material.parent?.props.style.paddingVertical).toBeUndefined();
  expect(bottom()).toBe(62);
  expect(texts()).toEqual(['5', 'conversations.conversation_deleted']);
  expect(timing).toHaveBeenCalledWith(0, { duration: 5000, easing: 'linear' });
  const undo = () => renderer.root.findByType(AppButton);
  expect(undo().props.label).toBe('conversations.undo_delete');
  expect(undo().props).toMatchObject({ compact: true, compactAxis: 'none', minimumSize: 44 });
  expect(undo().props.labelColor).not.toBe('#34C759');
  expect(undo().props.labelColor).toBe(undo().props.iconLeft.props.color);
  expect(undo().props.iconLeft.props.style.transform).toEqual([{ scaleX: 1 }]);
  expect(undo().parent?.props.style).toMatchObject({ alignSelf: 'center' });
  expect(material.parent?.findAllByType(AppText)[1]?.props).toMatchObject({
    accessibilityLabel: 'Deleting in 5 s',
    style: { flex: 1, paddingVertical: 4 },
  });
  expect(announce).toHaveBeenCalledWith('Deleting in 5 s. conversations.undo_delete');

  mockRTL = true;
  act(() => {
    showToast('Other feedback');
    jest.advanceTimersByTime(2000);
  });
  expect(texts()).toEqual(['3', 'conversations.conversation_deleted']);
  expect(
    timing.mock.calls.filter(
      ([, options]: [number, { easing: string }]) => options.easing === 'linear',
    ),
  ).toHaveLength(1);
  expect(undo().props.iconLeft.props.style.transform).toEqual([{ scaleX: -1 }]);
  expect(announce).toHaveBeenCalledTimes(1);
  act(() => {
    undo().props.onPress();
  });
  expect(texts()).toEqual(['Other feedback']);
  expect(bottom()).toBe(62);
  expect(renderer.root.findByType(FloatingMaterial).parent?.props.style).toMatchObject({
    width: '100%',
    maxWidth: 288,
    minHeight: 44,
    borderRadius: 16,
  });
  act(() => {
    jest.advanceTimersByTime(5000);
  });
  expect(commit).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  useToastStore.getState().hide();
  announce.mockRestore();
  jest.useRealTimers();
});

it('keeps one web announcement mounted with stable text as the countdown ticks', () => {
  jest.useFakeTimers();
  mockReducedMotion = true;
  const timing = jest.requireMock('react-native-reanimated').withTiming;
  timing.mockClear();
  const platform = jest.replaceProperty(Platform, 'OS', 'web');
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <>
        <Toast />
        <Toast managesLifetime={false} />
      </>,
    );
  });
  const live = renderer.root.findAllByType(View).filter((view) => view.props.role === 'status');
  expect(live).toHaveLength(1);
  expect(live[0].findAllByType(AppText)).toHaveLength(0);
  act(() => {
    scheduleConversationDeletion('account', 'web-undo', { commit: jest.fn(), onError: jest.fn() });
  });
  const announcement = live[0].findByType(AppText);
  expect(announcement.props.children).toBe('Deleting in 5 s. conversations.undo_delete');
  const { Text: WebText, View: WebView } = jest.requireActual<{
    Text: typeof Text;
    View: typeof View;
  }>('react-native-web');
  const { renderToStaticMarkup } = jest.requireActual<{
    renderToStaticMarkup: (element: ReactNode) => string;
  }>('react-dom/server');
  const markup = renderToStaticMarkup(
    createElement(
      WebView,
      live[0].props,
      createElement(WebText, null, announcement.props.children),
    ),
  );
  expect(markup).toContain('role="status"');
  expect(markup).toContain('aria-live="polite"');
  expect(markup).toContain('Deleting in 5 s. conversations.undo_delete');
  act(() => {
    jest.advanceTimersByTime(2000);
  });
  expect(timing).not.toHaveBeenCalledWith(0, { duration: 5000, easing: 'linear' });
  const ring = renderer.root.findAllByType(Circle)[1]!;
  expect(ring.props.animatedProps.strokeDashoffset).toBe(0);
  expect(live[0].findByType(AppText)).toBe(announcement);
  expect(announcement.props.children).toBe('Deleting in 5 s. conversations.undo_delete');
  act(() => {
    renderer.root.findAllByType(AppButton)[0].props.onPress();
  });
  expect(live[0].findAllByType(AppText)).toHaveLength(0);
  act(() => renderer.unmount());
  platform.restore();
  mockReducedMotion = false;
  jest.useRealTimers();
});

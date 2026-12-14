import { Host, Picker, Text } from '@expo/ui/swift-ui';
import { Children, isValidElement, type ComponentProps } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import * as platformFlags from '@/lib/platform';
import { darkPalette, lightPalette } from '@/theme/palette';

import { AppText } from '../AppText';
import { FloatingMaterial } from '../FloatingMaterialFallback';
import { InteractivePressable } from '../InteractivePressable';
import { SegmentedControl } from '../SegmentedControlFallback';
import { SegmentedControl as IOSSegmentedControl } from '../SegmentedControl.ios';

let mockDirection: 'ltr' | 'rtl' = 'ltr';
let mockScheme: 'light' | 'dark' = 'dark';
let mockGlassAvailable = false;
let mockIntrinsicWidth = true;
jest.mock('@/lib/platform', () => ({
  ...jest.requireActual('@/lib/platform'),
  __esModule: true,
  IS_ANDROID: false,
  IS_ELECTRON: true,
}));
jest.mock('expo', () => ({
  ...jest.requireActual('expo'),
  requireOptionalNativeModule: () => ({
    usesNavigationSegments: true,
    get supportsIntrinsicWidthLimit() {
      return mockIntrinsicWidth;
    },
  }),
  requireNativeView: () => 'NativeGlassSegments',
}));
jest.mock('../useNativeGlass', () => ({ useNativeGlass: () => mockGlassAvailable }));
jest.mock('@expo/ui/swift-ui', () => ({
  Host: 'SwiftUIHost',
  Picker: 'SwiftUIPicker',
  Text: 'SwiftUIText',
}));
const mockCompletions: (() => void)[] = [];
jest.mock('../InteractivePressable', () => ({
  ...jest.requireActual('../InteractivePressable'),
  InteractivePressable: () => null,
}));
jest.mock('../AppText', () => ({ AppText: () => null }));
jest.mock('@/i18n/direction', () => ({ useLanguageDirection: () => mockDirection }));
jest.mock('@/theme', () => ({
  spacing: { xs: 4, md: 12, lg: 16 },
  radius: { full: 999 },
  uiDensity: { segmentedControlHeight: 32 },
  useThemeColors: () => {
    const { darkPalette, lightPalette } =
      jest.requireActual<typeof import('@/theme/palette')>('@/theme/palette');
    return mockScheme === 'light' ? lightPalette : darkPalette;
  },
  useEffectiveColorScheme: () => mockScheme,
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: { View: jest.requireActual('react-native').View },
  Easing: { inOut: () => () => 0, cubic: () => 0 },
  ReduceMotion: { System: 'system' },
  runOnJS: (callback: unknown) => callback,
  useAnimatedStyle: (callback: () => unknown) => callback(),
  useSharedValue: (value: unknown) =>
    jest.requireActual('react').useRef({
      value,
      set(next: unknown) {
        this.value = next;
      },
    }).current,
  withTiming: (value: unknown, _config: unknown, completed?: (finished: boolean) => void) => {
    if (completed) mockCompletions.push(() => completed(true));
    return value;
  },
}));

it.each([false, true])('uses the configured change timing (deferChange: %s)', (deferChange) => {
  const onChange = jest.fn();
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <SegmentedControl
        value="am"
        options={[
          { value: 'am', label: 'AM' },
          { value: 'pm', label: 'PM' },
        ]}
        onChange={onChange}
        deferChange={deferChange}
      />,
    );
  });
  const tabs = renderer.root.findAllByType(InteractivePressable);
  act(() => {
    tabs[0].props.onLayout({ nativeEvent: { layout: { x: 0, width: 100 } } });
    tabs[1].props.onLayout({ nativeEvent: { layout: { x: 100, width: 100 } } });
  });
  act(() => {
    tabs[1].props.onPress();
  });
  expect(onChange).toHaveBeenCalledTimes(deferChange ? 0 : 1);
  act(() => {
    mockCompletions.splice(0).forEach((finish) => finish());
  });
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith('pm');
  act(() => renderer.unmount());
});

it('fits a compact custom track within the title slot with room around the selection', () => {
  const options = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ] as const;
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <SegmentedControl
        value="light"
        options={options}
        onChange={jest.fn()}
        compact
        availableWidth={120}
      />,
    );
  });
  const track = renderer.root.findAllByProps({ accessibilityRole: 'tablist' })[0];
  expect(StyleSheet.flatten(track.props.style)).toMatchObject({
    alignSelf: 'center',
    padding: 4,
    maxWidth: 120,
  });
  expect(
    renderer.root
      .findAllByType(InteractivePressable)
      .every((tab) => tab.props.style.flex === undefined),
  ).toBe(true);
  act(() => renderer.unmount());
});

it('uses tighter label spacing on Electron', () => {
  const options = [
    { value: 'apps', label: 'My apps' },
    { value: 'discover', label: 'Discover' },
  ] as const;
  let renderer!: ReactTestRenderer;
  try {
    act(() => {
      renderer = create(
        <SegmentedControl compact value="apps" options={options} onChange={jest.fn()} />,
      );
    });
    const [tab] = renderer.root.findAllByType(InteractivePressable);
    const spaces = Children.toArray(tab.props.children({ pressed: false }).props.children).filter(
      (child) => isValidElement<ComponentProps<typeof View>>(child) && child.type === View,
    );
    expect(
      spaces.map(
        (space) =>
          isValidElement<ComponentProps<typeof View>>(space) &&
          StyleSheet.flatten(space.props.style)?.width,
      ),
    ).toEqual([12, 12]);
  } finally {
    act(() => renderer?.unmount());
  }
});

it.each([
  ['android', 'light', lightPalette],
  ['android', 'dark', darkPalette],
  ['electron', 'light', lightPalette],
  ['electron', 'dark', darkPalette],
] as const)('uses neutral selection on %s in %s appearance', (platform, scheme, palette) => {
  const options = [
    { value: 'apps', label: 'My Apps' },
    { value: 'discover', label: 'Discover' },
  ] as const;
  let renderer!: ReactTestRenderer;
  const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', platform === 'android');
  const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', platform === 'electron');
  mockScheme = scheme;
  try {
    act(() => {
      renderer = create(<SegmentedControl value="apps" options={options} onChange={jest.fn()} />);
    });
    const views = renderer.root.findAllByType(View);
    const track = renderer.root.findByType(FloatingMaterial);
    expect(track.props.fillColor).toBeUndefined();
    expect(track.findAllByType(Image)).toHaveLength(0);
    const layer = track.findByType(View);
    expect(StyleSheet.flatten(layer.props.style)).toMatchObject({
      backgroundColor: scheme === 'light' ? '#FAFAFB' : '#202022',
      borderColor: scheme === 'light' ? '#E5E5E8' : '#2E2E30',
      borderWidth: platform === 'android' ? 1 : StyleSheet.hairlineWidth,
      pointerEvents: 'none',
    });
    const capsule = views.find((view) => StyleSheet.flatten(view.props.style)?.top === 4);
    expect(StyleSheet.flatten(capsule?.props.style).backgroundColor).toBe(palette.insetFill);
    const labelColors = () =>
      renderer.root.findAllByType(InteractivePressable).map((tab) => {
        const label = Children.toArray(tab.props.children({ pressed: false }).props.children).find(
          (child) => isValidElement(child) && child.type === AppText,
        );
        return (
          isValidElement<ComponentProps<typeof AppText>>(label) &&
          StyleSheet.flatten(label.props.style).color
        );
      });
    expect(labelColors()).toEqual([palette.text, palette.textMuted]);
    const hoverLayer = (index: number, hovered: boolean) =>
      renderer.root
        .findAllByType(InteractivePressable)
        [index].props.children({ hovered, pressed: hovered }).props.children[0];
    expect(hoverLayer(0, true)).toBeNull();
    expect(hoverLayer(1, false)).toBeNull();
    expect(StyleSheet.flatten(hoverLayer(1, true).props.style)).toMatchObject({
      backgroundColor: palette.insetFill,
      opacity: 0.5,
      pointerEvents: 'none',
    });
    act(() => {
      renderer.root.findAllByType(InteractivePressable)[1].props.onPress();
    });
    expect(labelColors()).toEqual([palette.textMuted, palette.text]);
    expect(hoverLayer(1, true)).toBeNull();
  } finally {
    act(() => renderer?.unmount());
    mockScheme = 'dark';
    electron.restore();
    android.restore();
  }
});

it('uses a native segmented picker with controlled value, labels and RTL direction', () => {
  const onChange = jest.fn();
  const options = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ] as const;
  let renderer!: ReactTestRenderer;
  mockDirection = 'rtl';
  try {
    act(() => {
      renderer = create(
        <IOSSegmentedControl value="light" options={options} onChange={onChange} compact />,
      );
    });
    expect(renderer.root.findByType(Host).props).toMatchObject({
      colorScheme: 'dark',
      layoutDirection: 'rightToLeft',
      matchContents: { horizontal: true },
    });
    const native = renderer.root.findByType(Picker);
    expect(native.props.selection).toBe('light');
    expect(native.props.modifiers).toContainEqual(
      expect.objectContaining({ $type: 'pickerStyle' }),
    );
    expect(native.findAllByType(Text).map((text) => text.props.children)).toEqual([
      'Light',
      'Dark',
    ]);
    act(() => {
      native.props.onSelectionChange('light');
      native.props.onSelectionChange('obsolete');
      native.props.onSelectionChange('dark');
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('dark');
    act(() => {
      renderer.update(
        <IOSSegmentedControl value="dark" options={options} onChange={onChange} compact />,
      );
    });
    expect(renderer.root.findByType(Picker).props.selection).toBe('dark');
  } finally {
    act(() => {
      renderer?.unmount();
    });
    mockDirection = 'ltr';
  }
});

it('uses the native glass control when available and forwards only current options', () => {
  const onChange = jest.fn();
  const options = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
  ] as const;
  let renderer!: ReactTestRenderer;
  mockGlassAvailable = true;
  try {
    act(() => {
      renderer = create(
        <IOSSegmentedControl value="light" options={options} onChange={onChange} compact />,
      );
    });
    const native = renderer.root.find((node) => String(node.type) === 'NativeGlassSegments');
    expect(native.props).toMatchObject({ options, selection: 'light', compact: true, height: 32 });
    expect(renderer.root.findAllByType(Picker)).toHaveLength(0);
    act(() => {
      native.props.onSelectionChange({ nativeEvent: { selection: 'stale' } });
      native.props.onSelectionChange({ nativeEvent: { selection: 'dark' } });
      native.props.onSelectionChange({ nativeEvent: { selection: 'light' } });
    });
    expect(onChange.mock.calls).toEqual([['dark'], ['light']]);

    mockGlassAvailable = false;
    act(() => {
      renderer.update(
        <IOSSegmentedControl value="dark" options={options} onChange={onChange} compact />,
      );
    });
    expect(renderer.root.findByType(Picker).props.selection).toBe('dark');
  } finally {
    act(() => {
      renderer?.unmount();
    });
    mockGlassAvailable = false;
  }
});

it.each([true, false])(
  'backs the floating iOS picker with the theme surface (native glass: %s)',
  (available) => {
    const options = [
      { value: 'emoji', label: 'Emoji' },
      { value: 'stickers', label: 'Stickers' },
    ] as const;
    let renderer!: ReactTestRenderer;
    mockGlassAvailable = available;
    try {
      const control = (overContent: boolean) => (
        <IOSSegmentedControl
          value="emoji"
          options={options}
          onChange={jest.fn()}
          compact
          overContent={overContent}
        />
      );
      act(() => {
        renderer = create(control(true));
      });
      const host = () => renderer.root.findByType(Host);
      expect(host().props.matchContents).toEqual({ horizontal: true });
      expect(StyleSheet.flatten(host().props.style)).toMatchObject({
        backgroundColor: darkPalette.surfaceElevated,
        borderRadius: 16,
      });
      act(() => {
        renderer.update(control(false));
      });
      expect(StyleSheet.flatten(host().props.style).backgroundColor).toBeUndefined();
    } finally {
      act(() => {
        renderer?.unmount();
      });
      mockGlassAvailable = false;
    }
  },
);

it.each([true, false])(
  'fits compact native segments inside the measured title width (intrinsic: %s)',
  (intrinsic) => {
    const options = [
      { value: 'my-apps', label: 'Мои приложения' },
      { value: 'discover', label: 'Обзор' },
    ] as const;
    let renderer!: ReactTestRenderer;
    mockGlassAvailable = true;
    mockIntrinsicWidth = intrinsic;
    try {
      act(() => {
        renderer = create(
          <IOSSegmentedControl
            value="my-apps"
            options={options}
            onChange={jest.fn()}
            compact
            availableWidth={104}
          />,
        );
      });
      const host = renderer.root.findByType(Host);
      expect(host.props.matchContents).toEqual(intrinsic ? { horizontal: true } : undefined);
      expect(StyleSheet.flatten(host.props.style)).toMatchObject({
        width: intrinsic ? undefined : 104,
        maxWidth: 104,
      });
      const segments = renderer.root.find((node) => String(node.type) === 'NativeGlassSegments');
      expect(segments.props.compact).toBe(true);
      expect(segments.props.maximumWidth).toBe(intrinsic ? 104 : undefined);
    } finally {
      act(() => renderer?.unmount());
      mockGlassAvailable = false;
      mockIntrinsicWidth = true;
    }
  },
);

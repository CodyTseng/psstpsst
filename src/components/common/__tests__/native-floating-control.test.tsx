import { requireOptionalNativeModule } from 'expo-modules-core';
import { LucideProvider } from 'lucide-react-native/context';
import Ellipsis from 'lucide-react-native/icons/ellipsis';
import Plus from 'lucide-react-native/icons/plus';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { darkPalette, iconStrokeWidth, uiDensity } from '@/theme';
import { iconSize } from '@/theme/icons';

import { FloatingIconButton } from '../FloatingIconButton';
import { HeaderActionGroup } from '../HeaderActionGroup';
import { FloatingMaterial } from '../FloatingMaterial';
import { HeaderActionMenuButton } from '../HeaderActionMenuButton.ios';
import { HeaderMenuGlyph } from '../HeaderMenuGlyph';

jest.mock('../FloatingMaterial', () => ({ FloatingMaterial: () => null }));
jest.mock('../HeaderActionMenuButtonFallback', () => ({ HeaderActionMenuButton: () => null }));
jest.mock('expo-modules-core', () => {
  const actual = jest.requireActual('expo-modules-core');
  const nativeMenuModule = { supportsGlassTrigger: true, supportsGlassGroup: true };
  return {
    ...actual,
    requireOptionalNativeModule: (name: string) =>
      name === 'ExpoHeaderMenu' ? nativeMenuModule : actual.requireOptionalNativeModule(name),
    requireNativeViewManager: (name: string) =>
      name === 'ExpoHeaderMenu' ? 'NativeHeaderMenu' : actual.requireNativeViewManager(name),
  };
});
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (select: (state: { accent: 'blue'; preference: 'dark' }) => unknown) =>
    select({ accent: 'blue', preference: 'dark' }),
}));

it.each(['plus', 'ellipsis'] as const)(
  'uses the guarded native menu for the %s trigger',
  (symbol) => {
    const open = jest.fn();
    const unavailable = jest.fn();
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(
        <HeaderActionMenuButton
          label="Actions"
          symbol={symbol}
          variant="plain"
          items={[
            {
              key: 'open',
              title: 'Open',
              icon: null,
              systemImage: 'square.and.pencil',
              onPress: open,
            },
            {
              key: 'delete',
              title: 'Delete',
              icon: null,
              tone: 'danger',
              disabled: true,
              separatorBefore: true,
              onPress: unavailable,
            },
          ]}
        />,
      );
    });
    const menu = renderer.root.findByType('NativeHeaderMenu' as never);
    expect(menu.props.items).toEqual([
      expect.objectContaining({
        key: 'open',
        title: 'Open',
        systemImage: 'square.and.pencil',
        destructive: false,
      }),
      expect.objectContaining({
        key: 'delete',
        disabled: true,
        destructive: true,
        separatorBefore: true,
      }),
    ]);
    act(() => {
      menu.props.onSelect({ nativeEvent: { key: 'open' } });
      menu.props.onSelect({ nativeEvent: { key: 'delete' } });
    });
    expect(open).toHaveBeenCalledTimes(1);
    expect(unavailable).not.toHaveBeenCalled();
    expect(renderer.root.findByType(HeaderMenuGlyph).props.symbol).toBe(symbol);
    expect(renderer.root.findAllByType(FloatingMaterial)).toHaveLength(0);
    act(() => renderer.unmount());
  },
);

it('lets UIKit draw the standalone glass trigger and preserves the old binary fallback', () => {
  let renderer!: ReactTestRenderer;
  const button = <HeaderActionMenuButton label="Actions" items={[]} />;
  act(() => {
    renderer = create(button);
  });
  const nativeButton = () => renderer.root.findByType('NativeHeaderMenu' as never);
  expect(nativeButton().props.glassSymbol).toBe('plus');
  expect(renderer.root.findAllByType(HeaderMenuGlyph)).toHaveLength(0);
  expect(renderer.root.findAllByType(FloatingMaterial)).toHaveLength(0);
  act(() => renderer.unmount());

  const nativeModule = requireOptionalNativeModule<{ supportsGlassTrigger: boolean }>(
    'ExpoHeaderMenu',
  )!;
  nativeModule.supportsGlassTrigger = false;
  try {
    act(() => {
      renderer = create(button);
    });
    expect(nativeButton().props.glassSymbol).toBeUndefined();
    expect(renderer.root.findAllByType(HeaderMenuGlyph)).toHaveLength(1);
    expect(renderer.root.findAllByType(FloatingMaterial)).toHaveLength(1);
    act(() => renderer.unmount());
  } finally {
    nativeModule.supportsGlassTrigger = true;
  }
});

it('uses the full native glass capsule as the source with a separate leading action', () => {
  const onNearby = jest.fn();
  const onNew = jest.fn();
  const button = (
    <HeaderActionMenuButton
      label="Add"
      leadingAction={{ label: 'Nearby', icon: <View testID="radar" />, onPress: onNearby }}
      items={[{ key: 'new', title: 'New', icon: null, onPress: onNew }]}
    />
  );
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(button);
  });
  const menu = () => renderer.root.findByType('NativeHeaderMenu' as never);
  expect(menu().parent?.props.style).toMatchObject({ width: uiDensity.headerActionSize * 2 });
  expect(menu().props).toMatchObject({
    glassSymbol: 'plus',
    glassGroup: { leadingWidth: uiDensity.headerActionSize, rtl: false },
  });
  expect(menu().findByProps({ testID: 'radar' })).toBeDefined();
  expect(renderer.root.findAllByType(HeaderActionGroup)).toHaveLength(0);
  const radar = renderer.root.findByType(FloatingIconButton);
  expect(radar.props).toMatchObject({ accessibilityLabel: 'Nearby', icon: null });
  act(() => {
    radar.props.onPress();
  });
  expect(onNearby).toHaveBeenCalledTimes(1);
  expect(onNew).not.toHaveBeenCalled();
  act(() => {
    menu().props.onSelect({ nativeEvent: { key: 'new' } });
  });
  expect(onNew).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());

  const nativeModule = requireOptionalNativeModule<{ supportsGlassGroup: boolean }>(
    'ExpoHeaderMenu',
  )!;
  nativeModule.supportsGlassGroup = false;
  try {
    act(() => {
      renderer = create(button);
    });
    expect(renderer.root.findAllByType(HeaderActionGroup)).toHaveLength(1);
    expect(menu().props.glassGroup).toBeUndefined();
    expect(menu().props.glassSymbol).toBeNull();
    expect(
      renderer.root.findByType(FloatingIconButton).findByProps({ testID: 'radar' }),
    ).toBeDefined();
    act(() => renderer.unmount());
  } finally {
    nativeModule.supportsGlassGroup = true;
  }
});

it.each([
  ['plus', Plus, 20],
  ['ellipsis', Ellipsis, 22],
] as const)(
  'keeps the shared %s artwork at the header icon size and color',
  (symbol, Icon, drawingSize) => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<HeaderMenuGlyph symbol={symbol} />);
    });

    expect(renderer.root.findByType(Icon).props).toMatchObject({
      color: darkPalette.text,
      size: uiDensity.headerActionIconSize,
      strokeWidth: (iconStrokeWidth.default * drawingSize) / iconSize.standard,
    });
    if (symbol === 'ellipsis') {
      expect(renderer.root.findAllByType(Circle).map((dot) => dot.props.fill)).toEqual(
        Array(3).fill(darkPalette.text),
      );
    }
    act(() => renderer.unmount());
  },
);

it('applies the common Lucide weight to narrow imports and preserves explicit overrides', () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      <LucideProvider size={iconSize.standard} strokeWidth={iconStrokeWidth.default}>
        <Plus />
        <Plus size={iconSize.compact} strokeWidth={iconStrokeWidth.compact} />
      </LucideProvider>,
    );
  });
  const icons = renderer.root.findAllByType(Svg);
  expect(icons[0].props).toMatchObject({
    width: iconSize.standard,
    height: iconSize.standard,
    strokeWidth: iconStrokeWidth.default,
  });
  expect(icons[1].props).toMatchObject({
    width: iconSize.compact,
    height: iconSize.compact,
    strokeWidth: iconStrokeWidth.compact,
  });
  act(() => renderer.unmount());
});

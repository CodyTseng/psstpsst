import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform, StyleSheet, View } from 'react-native';

import { Circle } from 'react-native-svg';
import { RadioIndicator } from '../radio-indicator';
import { WalletReceiveMethodSelector } from '../../wallet/WalletReceiveMethodSelector';
import { AppText } from '../AppText';
import { ListRow } from '../ListRow';
import { ACCENTS, accentTextOnSurface, selectionMarkerColor } from '@/theme/accents';
import { darkPalette, lightPalette, ThemeColorsContext } from '@/theme';
import { MATERIAL_TONES } from '@/theme/palette';
import { ListGroup } from '../ListGroup';
import { SheetFrame } from '../SheetFrame';

jest.mock('react-native-reanimated', () => ({
  default: { createAnimatedComponent: (node: unknown) => node },
  Easing: { bezier: jest.fn() },
  ReduceMotion: {},
}));

// The Web preset runs without Electron's preload bridge.
jest.mock('@/lib/platform', () => {
  const platform = jest.requireActual('@/lib/platform');
  return { ...platform, IS_ELECTRON: !platform.IS_IOS && !platform.IS_ANDROID };
});
jest.mock('expo-router', () => ({ Color: { ios: { separator: 'native-separator' } } }));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (value: { preference: string }) => unknown) =>
    selector({ preference: 'light' }),
}));
jest.mock('@solar-icons/react-native/category/ui/Linear/Bolt', () => ({ Bolt: () => null }), {
  virtual: true,
});
jest.mock(
  '@solar-icons/react-native/category/money/Linear/Wallet',
  () => ({ Wallet: () => null }),
  { virtual: true },
);
jest.mock('../BottomSheet', () => ({
  BottomSheet: ({ children }: { children: React.ReactNode }) => {
    const { SheetFrame } = jest.requireActual('../SheetFrame');
    return (
      <SheetFrame bottomInset={0} onClose={jest.fn()}>
        {children}
      </SheetFrame>
    );
  },
}));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
jest.mock('../SheetHeader', () => ({ SheetHeader: () => null }));

it.each(['light', 'dark'] as const)(
  'uses the %s material divider inside sheets only, independently of outlines and press fills',
  (scheme) => {
    const palette = {
      ...(scheme === 'light' ? lightPalette : darkPalette),
      border: '#123456',
      interactionOverlay: '#654321',
      materialColorScheme: scheme,
    };
    const group = (
      <ListGroup>
        <View />
        <View />
      </ListGroup>
    );
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ThemeColorsContext.Provider value={palette}>
          {group}
          <SheetFrame bottomInset={0} onClose={jest.fn()}>
            {group}
            <RadioIndicator selected />
          </SheetFrame>
        </ThemeColorsContext.Provider>,
      );
    });
    try {
      const [page, sheet] = tree.root.findAllByType(ListGroup);
      const [pageLine, sheetLine] = [page, sheet].map(
        (list) =>
          list
            .findAllByType(View)
            .map((view) => StyleSheet.flatten(view.props.style))
            .find((style) => style?.height === StyleSheet.hairlineWidth)?.backgroundColor,
      );
      expect(pageLine).toBe(palette.border);
      const [ring, dot] = tree.root.findAllByType(Circle);
      const backdrop =
        Platform.OS === 'ios' ? palette.surfaceElevated : MATERIAL_TONES[scheme].fill;
      const marker = selectionMarkerColor(palette.accent, backdrop);
      expect(ring.props.stroke).toBe(marker);
      expect(dot.props.fill).toBe(marker);
      const glass = scheme === 'light' ? 'native-separator' : MATERIAL_TONES.dark.glassSeparator;
      expect(sheetLine).toBe(Platform.OS === 'ios' ? glass : MATERIAL_TONES[scheme].separator);
    } finally {
      act(() => tree.unmount());
    }
  },
);

it.each(['light', 'dark'] as const)(
  'keeps selected wallet labels and icons visible on a matching %s sheet',
  (scheme) => {
    const base = scheme === 'light' ? lightPalette : darkPalette;
    const backdrop = Platform.OS === 'ios' ? base.surfaceElevated : MATERIAL_TONES[scheme].fill;
    const palette = { ...base, materialColorScheme: scheme, accent: backdrop };
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ThemeColorsContext.Provider value={palette}>
          <WalletReceiveMethodSelector
            options={[
              { id: 'a', kind: 'wallet', label: 'Wallet A' },
              { id: 'b', kind: 'profile', label: 'Wallet B' },
            ]}
            selectedId="a"
            onSelect={jest.fn()}
          />
        </ThemeColorsContext.Provider>,
      );
    });
    try {
      const [selected, other] = tree.root.findByType(SheetFrame).findAllByType(ListRow);
      const expected = accentTextOnSurface(backdrop, backdrop);
      expect(selected.props.icon.props.color).toBe(expected);
      expect(selected.props.trailing.props.color).toBe(expected);
      expect(StyleSheet.flatten(selected.findAllByType(AppText)[0].props.style).color).toBe(
        expected,
      );
      expect(other.props.icon.props.color).toBe(base.text);
    } finally {
      act(() => tree.unmount());
    }
  },
);
it.each(['light', 'dark'] as const)(
  'includes the %s group fill when calculating radio contrast',
  (scheme) => {
    const base = scheme === 'light' ? lightPalette : darkPalette;
    const palette = {
      ...base,
      materialColorScheme: scheme,
      accent: scheme === 'light' ? ACCENTS.green.light.accent : '#000000',
    };
    const backdrop = Platform.OS === 'ios' ? base.surfaceElevated : MATERIAL_TONES[scheme].fill;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <ThemeColorsContext.Provider value={palette}>
          <SheetFrame bottomInset={0} onClose={jest.fn()}>
            <ListGroup>
              <RadioIndicator selected />
            </ListGroup>
          </SheetFrame>
        </ThemeColorsContext.Provider>,
      );
    });
    try {
      const [ring, dot] = tree.root.findAllByType(Circle);
      expect(ring.props.stroke).toBe(
        selectionMarkerColor(palette.accent, backdrop, palette.insetFill),
      );
      expect(dot.props.fill).toBe(ring.props.stroke);
    } finally {
      act(() => tree.unmount());
    }
  },
);

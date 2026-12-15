import { GlassView } from 'expo-glass-effect';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Platform, View } from 'react-native';

import { HeaderCorner } from '@/hooks/use-header-top-inset';
import { CenteredHeaderTitle } from '@/components/common/CenteredHeaderTitle';
import { AppButton } from '@/components/common/AppButton';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { FloatingMaterial, GlassSurface } from '@/components/common/FloatingMaterial';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { AppText } from '@/components/common/AppText';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { bottomBarHeight, darkPalette, lightPalette, uiDensity } from '@/theme';
import { accentTextOnSurface } from '@/theme/accents';
import { ChatComposerGate } from '../ChatComposerGate';
import { SelectionHeader } from '../SelectionHeader';
import { SelectionActionBar } from '../SelectionActionBar';

let mockPreference: 'light' | 'dark' = 'light';

let mockNativeGlass = false;
jest.mock('@/components/common/useNativeGlass', () => ({ useNativeGlass: () => mockNativeGlass }));

jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count?: number }) =>
      key === 'common.cancel'
        ? 'Cancel'
        : options?.count == null
          ? key
          : `${options.count} selected`,
  }),
}));

jest.mock(
  '@solar-icons/react-native/category/arrows-action/Linear/Forward',
  () => ({ Forward: () => null }),
  { virtual: true },
);
jest.mock(
  '@solar-icons/react-native/category/ui/Linear/DangerCircle',
  () => ({ DangerCircle: () => null }),
  { virtual: true },
);
jest.mock('lucide-react-native/icons/trash-2', () => () => null, { virtual: true });
jest.mock('@/components/common/ChromeBackdrop', () => ({ ChromeBackdrop: () => null }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockPreference }),
}));

describe('SelectionHeader', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockPreference = 'light';
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)(
    'protects only the selection count over wallpaper in %s mode',
    (preference, palette) => {
      mockPreference = preference;
      const props = { count: 2, onCancel: jest.fn() };
      act(() => {
        renderer = create(<SelectionHeader {...props} overWallpaper />);
      });
      const countStyle = () =>
        renderer!.root.findByType(CenteredHeaderTitle).findByType(AppText).props.style;
      const shadowKey = Platform.OS === 'web' ? 'textShadow' : 'textShadowColor';
      expect(countStyle()[shadowKey]).toContain(palette.background);
      expect(countStyle().color).toBe(palette.text);
      expect(countStyle().backgroundColor).toBeUndefined();
      expect(
        renderer!.root.findByType(AppButton).findByType(AppText).props.style[shadowKey],
      ).toBeUndefined();
      act(() => {
        renderer!.update(<SelectionHeader {...props} />);
      });
      expect(countStyle()[shadowKey]).toBeUndefined();
    },
  );

  it('reserves both a leading clock and the measured Cancel button for RTL selection', () => {
    act(() => {
      renderer = create(
        <HeaderCorner.Provider value={{ start: 144, end: 0, height: 82 }}>
          <SelectionHeader count={10} onCancel={jest.fn()} />
        </HeaderCorner.Provider>,
      );
    });
    const cancel = renderer!.root.findByType(AppButton);
    act(() => {
      cancel.parent!.props.onLayout({ nativeEvent: { layout: { width: 144 } } });
    });
    expect(renderer!.root.findByType(CenteredHeaderTitle).props.sideInset).toMatchObject({
      start: 144 + 26 + 144 + 4,
    });
  });

  it.each([
    ['light', lightPalette.text],
    ['dark', darkPalette.text],
  ] as const)(
    'renders Cancel as an enabled %s-theme floating header action',
    (preference, color) => {
      mockPreference = preference;
      const onCancel = jest.fn();

      act(() => {
        renderer = create(<SelectionHeader count={2} onCancel={onCancel} />);
      });

      const cancel = renderer!.root.findByType(AppButton);
      expect(cancel.props).toMatchObject({
        label: 'Cancel',
        variant: 'floating',
      });
      expect(cancel.findByType(AppText).props.style.color).toBe(color);

      act(() => {
        cancel.props.onPress();
      });
      expect(onCancel).toHaveBeenCalledTimes(1);
    },
  );
});

describe('SelectionActionBar', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockPreference = 'light';
    mockNativeGlass = false;
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('pairs each icon with a visible action label in %s mode', (preference, palette) => {
    mockPreference = preference;
    const onForward = jest.fn();
    const onDelete = jest.fn();
    act(() => {
      renderer = create(<SelectionActionBar count={2} onForward={onForward} onDelete={onDelete} />);
    });
    expect(renderer!.root.findByType(ChromeBackdrop).props).toMatchObject({
      scrollbarOcclusion: 'bottom',
      floatingFadeHeight:
        uiDensity.composerActionSize + uiDensity.composerPaddingBottom + getComposerBottomInset(0),
    });
    const [forward, remove] = renderer!.root.findAllByType(AppButton);
    for (const [button, label, color] of [
      [forward, 'chat.actions.forward', palette.text],
      [remove, 'common.delete', accentTextOnSurface(palette.danger, palette.dangerSoft)],
    ] as const) {
      expect(button.props).toMatchObject({
        accessibilityLabel: label,
        disabled: false,
        iconLeft: { props: { color } },
      });
      expect(button.findByType(AppText).props).toMatchObject({ children: label, style: { color } });
      act(() => {
        button.props.onPress();
      });
    }
    expect(onForward).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])(
    'retains the disabled selection surfaces with native glass set to %s',
    (nativeGlass) => {
      mockNativeGlass = nativeGlass;
      act(() => {
        renderer = create(
          <SelectionActionBar count={0} onForward={jest.fn()} onDelete={jest.fn()} />,
        );
      });
      const root = renderer!.root;
      if (Platform.OS === 'android') {
        expect(root.findAllByType(GlassView)).toHaveLength(0);
        expect(root.findAllByType(FloatingMaterial)).toHaveLength(2);
        expect(root.findByProps({ fillColor: lightPalette.dangerSoft })).toBeDefined();
        return;
      }
      expect(root.findAllByType(GlassView)).toHaveLength(nativeGlass ? 2 : 0);
      expect(root.findByType(GlassSurface).props.color).toBe(lightPalette.dangerSoft);
      if (nativeGlass) {
        expect(root.findByType(GlassSurface).findByType(GlassView).props.tintColor).toBe(
          lightPalette.dangerSoft,
        );
      }
    },
  );

  it('keeps selection restrictions and omits Delete in nearby chats', () => {
    const props = { onForward: jest.fn(), onDelete: jest.fn() };
    const disabled = () =>
      renderer!.root.findAllByType(AppButton).map((button) => button.props.disabled);
    act(() => {
      renderer = create(<SelectionActionBar {...props} count={0} />);
    });
    expect(disabled()).toEqual([true, true]);
    act(() => {
      renderer!.update(<SelectionActionBar {...props} count={1} deleteDisabled />);
    });
    expect(disabled()).toEqual([false, true]);
    act(() => {
      renderer!.update(
        <SelectionActionBar count={1} onForward={props.onForward} forwardDisabled />,
      );
    });
    expect(renderer!.root.findByType(AppText).props.children).toBe('chat.actions.forward');
    expect(disabled()).toEqual([true]);
  });
});

it.each(['unsupported', 'proximity_identity_changed', 'group_read_only'] as const)(
  'uses floating material for the %s composer notice',
  (status) => {
    const onPressDetails = jest.fn();
    let renderer!: ReactTestRenderer;
    try {
      act(() => {
        renderer = create(<ChatComposerGate status={status} onPressDetails={onPressDetails} />);
      });
      expect(renderer.root.findByType(FloatingMaterial).props.solid).toBeFalsy();
      if (status === 'unsupported') {
        act(() => {
          renderer.root.findByType(InteractivePressable).props.onPress();
        });
        expect(onPressDetails).toHaveBeenCalledTimes(1);
      } else {
        expect(renderer.root.findAllByType(InteractivePressable)).toHaveLength(0);
      }
    } finally {
      act(() => renderer?.unmount());
    }
  },
);

it('lets read-only notices wrap above the resting composer clearance', () => {
  const onPressDetails = jest.fn();
  let renderer!: ReactTestRenderer;
  try {
    act(() => {
      renderer = create(
        <ChatComposerGate status="group_read_only" onPressDetails={onPressDetails} />,
      );
    });
    const row = renderer.root
      .findAllByType(View)
      .find((view) => view.props.style?.minHeight === uiDensity.composerActionSize)?.props.style;
    expect(row).toMatchObject({
      marginTop: uiDensity.composerPaddingTop,
      marginBottom: uiDensity.composerPaddingBottom,
    });
    expect(row.minHeight + row.marginTop + row.marginBottom).toBe(bottomBarHeight);
    expect(row.height).toBeUndefined();
    expect(renderer.root.findByType(AppText).props.numberOfLines).toBeUndefined();
  } finally {
    act(() => renderer?.unmount());
  }
});

import { BlurView } from 'expo-blur';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import * as platformFlags from '@/lib/platform';
import { darkPalette, lightPalette } from '@/theme';

import { AppButton } from '../AppButton';
import { ChromeBlurTarget } from '../ChromeBlurTarget';
import { FloatingMaterial, GlassSurface } from '../FloatingMaterial';
import { FloatingMaterial as FallbackMaterial } from '../FloatingMaterialFallback';
import { HeaderActionGroup } from '../HeaderActionGroup';
import { HeaderActionMenuButton } from '../HeaderActionMenuButtonFallback';
import { IconButton } from '../IconButton';
import { InteractionOverlay } from '../InteractionOverlay';
import { InteractivePressable } from '../InteractivePressable';

let mockThemePreference: 'light' | 'dark' = 'light';
jest.mock('react-i18next', () => ({ useTranslation: () => ({ i18n: { language: 'en' } }) }));
jest.mock('@/lib/platform', () => ({ __esModule: true, IS_ELECTRON: true, IS_ANDROID: false }));
jest.mock('expo-blur', () => ({ BlurView: 'BlurView' }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue'; preference: 'light' | 'dark' }) => unknown) =>
    selector({ accent: 'blue', preference: mockThemePreference }),
}));

describe('Button feedback', () => {
  let renderer: ReactTestRenderer | undefined;

  beforeEach(() => {
    mockThemePreference = 'light';
  });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('layers the shared interaction overlay over a plain icon press', () => {
    act(() => {
      renderer = create(<IconButton accessibilityLabel="Action" icon={<View />} variant="plain" />);
    });

    const pressable = renderer!.root.findByType(InteractivePressable);
    expect(StyleSheet.flatten(pressable.props.style({ pressed: true }))).toMatchObject({
      backgroundColor: 'transparent',
    });
    expect(pressable.props.children({ pressed: true }).props.children[1].type).toBe(
      InteractionOverlay,
    );
  });

  it('keeps floating toolbar icons in the original hit target with rounded feedback', () => {
    act(() => {
      renderer = create(<IconButton icon={<View />} variant="floating" size={40} hitSlop={6} />);
    });
    const pressable = renderer!.root.findByType(InteractivePressable);
    const [material, overlay, foreground] = pressable.props.children({ pressed: true }).props
      .children;
    expect(pressable.props.hitSlop).toBe(6);
    expect(material.type).toBe(FloatingMaterial);
    expect(material.props.cornerRadius).toBe(20);
    expect(overlay.type).toBe(InteractionOverlay);
    expect(overlay.props).toMatchObject({ borderRadius: 20, inset: 0 });
    expect(foreground.props.style).toMatchObject({ zIndex: 1, pointerEvents: 'none' });
  });

  it.each(['floating', 'plain', 'accent'] as const)(
    'keeps the %s button visually steady while leaving it disabled during a local check',
    (variant) => {
      const button = (pending: boolean) => (
        <IconButton
          variant={variant}
          icon={<View />}
          disabled={pending}
          keepEnabledAppearance={pending}
        />
      );
      act(() => {
        renderer = create(button(true));
      });
      const snapshot = () => {
        const pressable = renderer!.root.findByType(InteractivePressable);
        return {
          disabled: pressable.props.disabled,
          restingStyle: StyleSheet.flatten(pressable.props.style({ pressed: false })),
          material: renderer!.root.findAllByType(FloatingMaterial).map((node) => node.props),
        };
      };
      const pending = snapshot();
      act(() => {
        renderer!.update(button(false));
      });
      expect(pending.disabled).toBe(true);
      expect(snapshot()).toEqual({ ...pending, disabled: false });
    },
  );

  it('insets grouped feedback independently of each button’s full hit target', () => {
    const click = jest.fn();
    act(() => {
      renderer = create(
        <HeaderActionGroup>
          <IconButton icon={<View />} variant="plain" size={36} hitSlop={6} onPress={click} />
          <AppButton label="Action" variant="floating" />
        </HeaderActionGroup>,
      );
    });
    const [icon, button] = renderer!.root.findAllByType(InteractivePressable);
    expect(StyleSheet.flatten(icon.props.style({ pressed: true }))).toMatchObject({
      width: 36,
      height: 36,
    });
    expect(icon.props.hitSlop).toBe(6);
    expect(icon.props.children({ pressed: true }).props.children[1].props).toMatchObject({
      inset: 2,
      borderRadius: 18,
    });
    expect(button.props.children({ pressed: true }).props.children[2].props.inset).toBe(2);
    act(() => {
      icon.props.onPress();
    });
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('insets both targets in the grouped header menu, including the anchored trigger', () => {
    act(() => {
      renderer = create(
        <HeaderActionMenuButton
          label="Chat actions"
          items={[]}
          leadingAction={{ label: 'People Nearby', icon: <View />, onPress: jest.fn() }}
        />,
      );
    });
    const targets = renderer!.root.findAllByType(InteractivePressable);
    expect(targets.map((target) => target.props.accessibilityLabel)).toEqual([
      'People Nearby',
      'Chat actions',
    ]);
    for (const target of targets) {
      expect(StyleSheet.flatten(target.props.style({ pressed: true }))).toMatchObject({
        width: 36,
        height: 36,
      });
      const feedback = target.props.children({ pressed: true }).props.children[1];
      expect(feedback.type).toBe(InteractionOverlay);
      expect(feedback.props).toMatchObject({ inset: 2, borderRadius: 18 });
    }
  });

  it('keeps full feedback when only one button is rendered in a group', () => {
    act(() => {
      renderer = create(
        <HeaderActionGroup>
          <IconButton icon={<View />} variant="plain" />
          {null}
        </HeaderActionGroup>,
      );
    });
    const pressable = renderer!.root.findByType(InteractivePressable);
    expect(pressable.props.children({ pressed: true }).props.children[1].props.inset).toBe(0);
  });

  it('keeps the rectangular utility handle and its hit target rectangular', () => {
    act(() => {
      renderer = create(<IconButton width={24} height={56} shape="rectangle" icon={<View />} />);
    });
    const pressable = renderer!.root.findByType(InteractivePressable);
    expect(StyleSheet.flatten(pressable.props.style({ pressed: true }))).toMatchObject({
      width: 24,
      height: 56,
      borderRadius: 0,
    });
    expect(pressable.props.children({ pressed: true }).props.children[1].type).toBe(
      InteractionOverlay,
    );
  });

  it('uses a solid danger fill for destructive icon actions', () => {
    act(() => {
      renderer = create(
        <IconButton accessibilityLabel="Discard" icon={<View />} variant="danger" />,
      );
    });

    const pressable = renderer!.root.findByType(InteractivePressable);
    const style = pressable.props.style({ pressed: false });
    expect(style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: lightPalette.danger })]),
    );
    expect(pressable.props.children({ pressed: false }).props.children[0].props).toMatchObject({
      fillColor: lightPalette.danger,
      outlineColor: lightPalette.background,
    });
    expect(pressable.props.children({ pressed: true }).props.children[1].type).toBe(
      InteractionOverlay,
    );
  });

  it.each(['primary', 'danger'] as const)(
    'applies Electron material to the %s role, even with iOS tint enabled',
    (variant) => {
      act(() => {
        renderer = create(<AppButton label="Action" variant={variant} tintedGlass />);
      });
      expect(renderer!.root.findByType(FloatingMaterial).props).toMatchObject({
        fillColor: variant === 'primary' ? lightPalette.accent : lightPalette.dangerSoft,
        outlineColor: variant === 'primary' ? lightPalette.accentForeground : lightPalette.danger,
        solid: false,
      });
      expect(renderer!.root.findAllByType(GlassSurface)).toHaveLength(0);
    },
  );

  it('keeps iOS glass at full opacity and dims only the disabled icon', async () => {
    const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const icon = jest.fn(() => <View />);
    const button = (disabled = false) => (
      <IconButton icon={icon} variant="accent" tintedGlass size={44} disabled={disabled} />
    );
    try {
      await act(async () => {
        renderer = create(button());
      });
      const pressable = renderer!.root.findByType(InteractivePressable);
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false })).backgroundColor).toBe(
        'transparent',
      );
      expect(renderer!.root.findByType(GlassSurface).props).toMatchObject({
        tintColor: lightPalette.accent,
        color: lightPalette.accent,
        cornerRadius: 22,
      });
      expect(pressable.props.children({ pressed: true }).props.children[1].props.borderRadius).toBe(
        22,
      );

      await act(async () => {
        renderer!.update(button(true));
      });
      expect(pressable.props.disabled).toBe(true);
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false }))).toMatchObject({
        backgroundColor: 'transparent',
        opacity: 1,
      });
      expect(renderer!.root.findByType(GlassSurface).props.tintColor).toBe(lightPalette.accent);
      expect(icon).toHaveBeenLastCalledWith(lightPalette.accentForeground);
      expect(
        pressable.props.children({ pressed: false }).props.children[2].props.style.opacity,
      ).toBe(0.5);

      await act(async () => {
        renderer!.update(<IconButton icon={<View />} variant="floating" disabled />);
      });
      expect(renderer!.root.findByType(FloatingMaterial).props.solid).toBeFalsy();
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false })).opacity).toBe(1);
      expect(
        pressable.props.children({ pressed: false }).props.children[2].props.style.opacity,
      ).toBe(0.5);
    } finally {
      electron.restore();
    }
  });

  it('pairs the muted Electron fill with its disabled icon colour', () => {
    const icon = jest.fn(() => <View />);
    act(() => {
      renderer = create(<IconButton icon={icon} variant="accent" tintedGlass disabled />);
    });
    expect(renderer!.root.findByType(FloatingMaterial).props.fillColor).toBe(
      lightPalette.surfaceMuted,
    );
    expect(icon).toHaveBeenLastCalledWith(lightPalette.textMuted);
  });

  it('preserves the colored material and outline on Electron when tint is requested', () => {
    act(() => {
      renderer = create(<IconButton icon={<View />} variant="accent" tintedGlass />);
    });
    expect(renderer!.root.findByType(FloatingMaterial).props).toMatchObject({
      fillColor: lightPalette.accent,
      outlineColor: lightPalette.accentForeground,
    });
    expect(renderer!.root.findAllByType(GlassSurface)).toHaveLength(0);
  });

  it('keeps the color opaque and draws the outline from the paired foreground', () => {
    act(() => {
      renderer = create(
        <FallbackMaterial fillColor={lightPalette.accent} outlineColor="#F0F8FF" />,
      );
    });
    const material = renderer!.root.findByType(View);
    expect(StyleSheet.flatten(material.props.style)).toMatchObject({
      backgroundColor: lightPalette.accent,
      borderColor: 'rgba(240,248,255,0.085)',
      borderWidth: StyleSheet.hairlineWidth,
      pointerEvents: 'none',
    });
  });

  it.each([
    ['light', '#FAFAFB', '#E5E5E8'],
    ['dark', '#202022', '#2E2E30'],
  ] as const)(
    'draws a single desktop border from the first render in %s mode',
    (scheme, fill, border) => {
      mockThemePreference = scheme;
      act(() => {
        renderer = create(<FallbackMaterial cornerRadius={18} />);
      });
      const material = renderer!.root.findByType(View);
      expect(material.props.onLayout).toBeUndefined();
      expect(material.props.children).toBeUndefined();
      expect(StyleSheet.flatten(material.props.style)).toMatchObject({
        borderRadius: 18,
        backgroundColor: fill,
        borderColor: border,
        borderWidth: StyleSheet.hairlineWidth,
      });
    },
  );

  it('draws opaque outlined Android controls even inside a backdrop target', () => {
    const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', true);
    const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const hairline = jest.spyOn(StyleSheet, 'hairlineWidth', 'get').mockReturnValue(0.5);
    const target = { current: null };
    try {
      act(() => {
        renderer = create(
          <ChromeBlurTarget.Provider value={target}>
            <FallbackMaterial />
            <FallbackMaterial fillColor={lightPalette.accent} />
            <FallbackMaterial solid />
          </ChromeBlurTarget.Provider>,
        );
      });
      expect(renderer!.root.findAllByType(BlurView)).toHaveLength(0);
      const [neutral, accent, solid] = renderer!.root
        .findAllByType(FallbackMaterial)
        .map((material) => StyleSheet.flatten(material.findByType(View).props.style));
      expect(neutral).toMatchObject({
        backgroundColor: '#FAFAFB',
        borderColor: '#E5E5E8',
        borderWidth: 1,
      });
      expect(accent).toMatchObject({ backgroundColor: lightPalette.accent, borderWidth: 1 });
      expect(solid).toMatchObject({ borderColor: lightPalette.border, borderWidth: 0.5 });
    } finally {
      hairline.mockRestore();
      electron.restore();
      android.restore();
    }
  });

  it.each(['light', 'dark'] as const)(
    'matches the elevated list-row surface for secondary icons in %s mode',
    (scheme) => {
      mockThemePreference = scheme;
      const palette = scheme === 'light' ? lightPalette : darkPalette;
      act(() => {
        renderer = create(
          <IconButton accessibilityLabel="Action" icon={<View />} variant="secondary" />,
        );
      });

      const pressable = renderer!.root.findByType(InteractivePressable);
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false }))).toMatchObject({
        backgroundColor: palette.surfaceElevated,
        borderColor: palette.border,
        borderWidth: 1,
      });
      expect(StyleSheet.flatten(pressable.props.style({ pressed: true }))).toMatchObject({
        backgroundColor: palette.surfaceElevated,
      });
      expect(pressable.props.children({ pressed: true }).props.children[1].type).toBe(
        InteractionOverlay,
      );
    },
  );

  it('lightens opaque media controls equally on hover and press in both themes', () => {
    for (const theme of ['light', 'dark'] as const) {
      mockThemePreference = theme;
      const palette = theme === 'light' ? lightPalette : darkPalette;
      act(() => {
        const button = <IconButton accessibilityLabel="Action" icon={<View />} variant="overlay" />;
        if (renderer) renderer.update(button);
        else renderer = create(button);
      });

      const pressable = renderer!.root.findByType(InteractivePressable);
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false }))).toMatchObject({
        backgroundColor: palette.overlayControl,
        borderColor: palette.overlayControlBorder,
        borderWidth: 1,
      });
      expect(StyleSheet.flatten(pressable.props.style({ pressed: true })).backgroundColor).toBe(
        palette.overlayControlActive,
      );
      expect(pressable.props.children({ pressed: true }).props.children[1]).toBeNull();
    }
  });

  it('replaces the media fill inside an inset AppButton without tinting its background twice', () => {
    act(() => {
      renderer = create(
        <HeaderActionGroup>
          <AppButton label="1×" variant="overlay" />
          <IconButton icon={<View />} variant="overlay" />
        </HeaderActionGroup>,
      );
    });
    const [pressable] = renderer!.root.findAllByType(InteractivePressable);
    expect(pressable.props.style({ pressed: true }).backgroundColor).toBe('transparent');
    expect(pressable.props.children({ pressed: true }).props.children[2].props).toMatchObject({
      color: lightPalette.overlayControlActive,
      restingColor: lightPalette.overlayControl,
      inset: 2,
    });
  });

  it('keeps disabled icons unchanged when hovered or given stale native press state', () => {
    act(() => {
      renderer = create(<IconButton icon={<View />} variant="overlay" disabled />);
    });
    const pressable = () =>
      renderer!.root.find(
        (node) =>
          typeof node.props.onPointerEnter === 'function' && typeof node.props.style === 'function',
      );
    const resting = StyleSheet.flatten(pressable().props.style({ pressed: false }));
    act(() => {
      pressable().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } });
    });
    expect(StyleSheet.flatten(pressable().props.style({ pressed: true, hovered: true }))).toEqual(
      resting,
    );
  });

  it('removes existing icon hover feedback as soon as the button becomes disabled', () => {
    const renderButton = (disabled: boolean) => (
      <IconButton icon={<View />} variant="overlay" disabled={disabled} />
    );
    act(() => {
      renderer = create(renderButton(false));
    });
    const pressable = () =>
      renderer!.root.find(
        (node) =>
          typeof node.props.onPointerEnter === 'function' && typeof node.props.style === 'function',
      );
    const background = () =>
      StyleSheet.flatten(pressable().props.style({ pressed: false })).backgroundColor;
    act(() => {
      pressable().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } });
    });
    expect(background()).toBe(lightPalette.overlayControlActive);
    act(() => {
      renderer!.update(renderButton(true));
    });
    expect(background()).toBe(lightPalette.overlayControl);
    act(() => {
      pressable().props.onPointerLeave({ nativeEvent: { pointerType: 'mouse' } });
    });
    act(() => {
      renderer!.update(renderButton(false));
    });
    expect(background()).toBe(lightPalette.overlayControl);
  });

  it.each(['disabled', 'loading'] as const)(
    'suppresses ghost-button hover when %s becomes true',
    (state) => {
      const renderButton = (inactive: boolean) => (
        <AppButton label="Action" variant="ghost" {...{ [state]: inactive }} />
      );
      act(() => {
        renderer = create(renderButton(false));
      });
      const pressable = () =>
        renderer!.root.find(
          (node) =>
            typeof node.props.onPointerEnter === 'function' &&
            typeof node.props.style === 'function',
        );
      act(() => {
        pressable().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } });
      });
      expect(renderer!.root.findAllByType(InteractionOverlay)).toHaveLength(1);
      expect(renderer!.root.findByType(InteractionOverlay).props.inset).toBe(0);
      act(() => {
        renderer!.update(renderButton(true));
      });
      const disabledStyle = StyleSheet.flatten(
        pressable().props.style({ pressed: true, hovered: true }),
      );
      expect(disabledStyle.backgroundColor).toBe('transparent');
      expect(disabledStyle.opacity).toBe(0.5);
      expect(renderer!.root.findAllByType(InteractionOverlay)).toHaveLength(0);
    },
  );
});

import { BlurView } from 'expo-blur';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Image, PixelRatio, StyleSheet, View } from 'react-native';
import { Rect, Stop } from 'react-native-svg';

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

  beforeEach(() => { mockThemePreference = 'light'; });

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it('layers the shared interaction overlay over a plain icon press', () => {
    act(() => {
      renderer = create(
        <IconButton accessibilityLabel="Action" icon={<View />} variant="plain" />,
      );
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
    act(() => { renderer = create(<IconButton icon={<View />} variant="floating" size={40} hitSlop={6} />); });
    const pressable = renderer!.root.findByType(InteractivePressable);
    const [material, overlay, foreground] = pressable.props.children({ pressed: true }).props.children;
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
        <IconButton variant={variant} icon={<View />} disabled={pending} keepEnabledAppearance={pending} />
      );
      act(() => { renderer = create(button(true)); });
      const snapshot = () => {
        const pressable = renderer!.root.findByType(InteractivePressable);
        return {
          disabled: pressable.props.disabled,
          restingStyle: StyleSheet.flatten(pressable.props.style({ pressed: false })),
          material: renderer!.root.findAllByType(FloatingMaterial).map(node => node.props),
        };
      };
      const pending = snapshot();
      act(() => { renderer!.update(button(false)); });
      expect(pending.disabled).toBe(true);
      expect(snapshot()).toEqual({ ...pending, disabled: false });
    },
  );

  it('insets grouped feedback independently of each button’s full hit target', () => {
    const click = jest.fn();
    act(() => {
      renderer = create(<HeaderActionGroup>
        <IconButton icon={<View />} variant="plain" size={36} hitSlop={6} onPress={click} />
        <AppButton label="Action" variant="floating" />
      </HeaderActionGroup>);
    });
    const [icon, button] = renderer!.root.findAllByType(InteractivePressable);
    expect(StyleSheet.flatten(icon.props.style({ pressed: true }))).toMatchObject({ width: 36, height: 36 });
    expect(icon.props.hitSlop).toBe(6);
    expect(icon.props.children({ pressed: true }).props.children[1].props)
      .toMatchObject({ inset: 2, borderRadius: 18 });
    expect(button.props.children({ pressed: true }).props.children[2].props.inset).toBe(2);
    act(() => { icon.props.onPress(); });
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('insets both targets in the grouped header menu, including the anchored trigger', () => {
    act(() => {
      renderer = create(<HeaderActionMenuButton
        label="Chat actions"
        items={[]}
        leadingAction={{ label: 'People Nearby', icon: <View />, onPress: jest.fn() }}
      />);
    });
    const targets = renderer!.root.findAllByType(InteractivePressable);
    expect(targets.map(target => target.props.accessibilityLabel)).toEqual(['People Nearby', 'Chat actions']);
    for (const target of targets) {
      expect(StyleSheet.flatten(target.props.style({ pressed: true }))).toMatchObject({ width: 36, height: 36 });
      const feedback = target.props.children({ pressed: true }).props.children[1];
      expect(feedback.type).toBe(InteractionOverlay);
      expect(feedback.props).toMatchObject({ inset: 2, borderRadius: 18 });
    }
  });

  it('keeps full feedback when only one button is rendered in a group', () => {
    act(() => {
      renderer = create(<HeaderActionGroup>
        <IconButton icon={<View />} variant="plain" />
        {null}
      </HeaderActionGroup>);
    });
    const pressable = renderer!.root.findByType(InteractivePressable);
    expect(pressable.props.children({ pressed: true }).props.children[1].props.inset).toBe(0);
  });

  it('keeps the rectangular utility handle and its hit target rectangular', () => {
    act(() => { renderer = create(<IconButton width={24} height={56} shape="rectangle" icon={<View />} />); });
    const pressable = renderer!.root.findByType(InteractivePressable);
    expect(StyleSheet.flatten(pressable.props.style({ pressed: true }))).toMatchObject({
      width: 24, height: 56, borderRadius: 0,
    });
    expect(pressable.props.children({ pressed: true }).props.children[1].type).toBe(InteractionOverlay);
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
      expect.arrayContaining([
        expect.objectContaining({ backgroundColor: lightPalette.danger }),
      ]),
    );
    expect(pressable.props.children({ pressed: false }).props.children[0].props).toMatchObject({
      fillColor: lightPalette.danger,
      outlineColor: lightPalette.background,
    });
    expect(pressable.props.children({ pressed: true }).props.children[1].type).toBe(
      InteractionOverlay,
    );
  });

  it.each(['primary', 'danger'] as const)('applies Electron material to the %s role, even with iOS tint enabled', variant => {
    act(() => { renderer = create(<AppButton label="Action" variant={variant} tintedGlass />); });
    expect(renderer!.root.findByType(FloatingMaterial).props).toMatchObject({
      fillColor: variant === 'primary' ? lightPalette.accent : lightPalette.dangerSoft,
      outlineColor: variant === 'primary' ? lightPalette.accentForeground : lightPalette.danger,
      solid: false,
    });
    expect(renderer!.root.findAllByType(GlassSurface)).toHaveLength(0);
  });

  it('tints an enabled accent icon on iOS and keeps a disabled button muted', () => {
    const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const button = (disabled = false) => <IconButton icon={<View />} variant="accent" tintedGlass size={44} disabled={disabled} />;
    try {
      act(() => { renderer = create(button()); });
      const pressable = renderer!.root.findByType(InteractivePressable);
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false })).backgroundColor).toBe('transparent');
      expect(renderer!.root.findByType(GlassSurface).props).toMatchObject({
        tintColor: lightPalette.accent, color: lightPalette.accent, cornerRadius: 22,
      });
      expect(pressable.props.children({ pressed: true }).props.children[1].props.borderRadius).toBe(22);

      act(() => { renderer!.update(button(true)); });
      expect(pressable.props.disabled).toBe(true);
      expect(StyleSheet.flatten(pressable.props.style({ pressed: false })).backgroundColor).toBe(lightPalette.surfaceMuted);
      expect(renderer!.root.findAllByType(GlassSurface)).toHaveLength(0);
    } finally {
      electron.restore();
    }
  });

  it('preserves the colored material and outline on Electron when tint is requested', () => {
    act(() => { renderer = create(<IconButton icon={<View />} variant="accent" tintedGlass />); });
    expect(renderer!.root.findByType(FloatingMaterial).props).toMatchObject({
      fillColor: lightPalette.accent, outlineColor: lightPalette.accentForeground,
    });
    expect(renderer!.root.findAllByType(GlassSurface)).toHaveLength(0);
  });

  it('keeps the color opaque and draws the outline from the paired foreground', () => {
    act(() => {
      renderer = create(<FallbackMaterial fillColor={lightPalette.accent} outlineColor={lightPalette.accentForeground} />);
    });
    const [material, inset] = renderer!.root.findAllByType(View);
    expect(StyleSheet.flatten(material.props.style)).toMatchObject({
      backgroundColor: lightPalette.accent,
      overflow: 'hidden',
      pointerEvents: 'none',
    });
    expect(StyleSheet.flatten(inset.props.style)).toMatchObject({
      backgroundColor: lightPalette.accent, top: 0.75, right: 0.75, bottom: 0.75, left: 0.75,
    });
    expect(renderer!.root.findAllByType(Image)).toHaveLength(0);
    expect(renderer!.root.findAllByType(Stop).map(node => node.props.stopColor)).toEqual(
      Array(3).fill(lightPalette.accentForeground),
    );
  });

  it('draws the desktop outline over the neutral fill from the first render', () => {
    act(() => {
      renderer = create(<FallbackMaterial />);
    });
    const material = renderer!.root.findAllByType(View)[0];
    expect(material.props.onLayout).toBeUndefined();
    expect(renderer!.root.findAllByType(Image)).toHaveLength(0);
    expect(StyleSheet.flatten(material.props.style).backgroundColor).toBe('#FAFAFB');
    expect(renderer!.root.findByType(Rect).props).toMatchObject({
      width: '100%', height: '100%', fill: expect.stringMatching(/^url\(#floating-outline-/),
    });
    expect(renderer!.root.findAllByType(Stop)).toHaveLength(2);
  });

  it.each([[2, 1], [3, 2 / 3]])('draws opaque Android floating controls on whole pixels at %sx density', (density, width) => {
    const android = jest.replaceProperty(platformFlags, 'IS_ANDROID', true);
    const electron = jest.replaceProperty(platformFlags, 'IS_ELECTRON', false);
    const pixelRatio = jest.spyOn(PixelRatio, 'get').mockReturnValue(density);
    const target = { current: null };
    try {
      act(() => {
        renderer = create(
          <ChromeBlurTarget.Provider value={target}>
            <FallbackMaterial />
            <FallbackMaterial fillColor={lightPalette.accent} />
          </ChromeBlurTarget.Provider>,
        );
      });
      expect(renderer!.root.findAllByType(BlurView)).toHaveLength(0);
      expect(renderer!.root.findAllByType(Rect)).toHaveLength(2);
      const materials = renderer!.root.findAllByType(FallbackMaterial);
      for (const [index, fill] of ['#FAFAFB', lightPalette.accent].entries()) {
        const [surface, inset] = materials[index].findAllByType(View);
        expect(StyleSheet.flatten(surface.props.style).backgroundColor).toBe(fill);
        expect(StyleSheet.flatten(inset.props.style)).toMatchObject({
          backgroundColor: fill, top: width, right: width, bottom: width, left: width,
        });
      }
    } finally {
      pixelRatio.mockRestore();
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
      expect(StyleSheet.flatten(pressable.props.style({ pressed: true })).backgroundColor)
        .toBe(palette.overlayControlActive);
      expect(pressable.props.children({ pressed: true }).props.children[1]).toBeNull();
    }
  });

  it('replaces the media fill inside an inset AppButton without tinting its background twice', () => {
    act(() => {
      renderer = create(<HeaderActionGroup>
        <AppButton label="1×" variant="overlay" />
        <IconButton icon={<View />} variant="overlay" />
      </HeaderActionGroup>);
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
    act(() => { renderer = create(<IconButton icon={<View />} variant="overlay" disabled />); });
    const pressable = () => renderer!.root.find((node) => typeof node.props.onPointerEnter === 'function' && typeof node.props.style === 'function');
    const resting = StyleSheet.flatten(pressable().props.style({ pressed: false }));
    act(() => { pressable().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } }); });
    expect(StyleSheet.flatten(pressable().props.style({ pressed: true, hovered: true }))).toEqual(resting);
  });

  it('removes existing icon hover feedback as soon as the button becomes disabled', () => {
    const renderButton = (disabled: boolean) => <IconButton icon={<View />} variant="overlay" disabled={disabled} />;
    act(() => { renderer = create(renderButton(false)); });
    const pressable = () => renderer!.root.find((node) => typeof node.props.onPointerEnter === 'function' && typeof node.props.style === 'function');
    const background = () => StyleSheet.flatten(pressable().props.style({ pressed: false })).backgroundColor;
    act(() => { pressable().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } }); });
    expect(background()).toBe(lightPalette.overlayControlActive);
    act(() => { renderer!.update(renderButton(true)); });
    expect(background()).toBe(lightPalette.overlayControl);
    act(() => { pressable().props.onPointerLeave({ nativeEvent: { pointerType: 'mouse' } }); });
    act(() => { renderer!.update(renderButton(false)); });
    expect(background()).toBe(lightPalette.overlayControl);
  });

  it.each(['disabled', 'loading'] as const)('suppresses ghost-button hover when %s becomes true', (state) => {
    const renderButton = (inactive: boolean) => <AppButton label="Action" variant="ghost" {...{ [state]: inactive }} />;
    act(() => { renderer = create(renderButton(false)); });
    const pressable = () => renderer!.root.find((node) => typeof node.props.onPointerEnter === 'function' && typeof node.props.style === 'function');
    act(() => { pressable().props.onPointerEnter({ nativeEvent: { pointerType: 'mouse' } }); });
    expect(renderer!.root.findAllByType(InteractionOverlay)).toHaveLength(1);
    expect(renderer!.root.findByType(InteractionOverlay).props.inset).toBe(0);
    act(() => { renderer!.update(renderButton(true)); });
    const disabledStyle = StyleSheet.flatten(pressable().props.style({ pressed: true, hovered: true }));
    expect(disabledStyle.backgroundColor).toBe('transparent');
    expect(disabledStyle.opacity).toBe(0.5);
    expect(renderer!.root.findAllByType(InteractionOverlay)).toHaveLength(0);
  });

});

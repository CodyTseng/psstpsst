import { createRef } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import {
  ThemeColorsContext,
  lightPalette,
  darkPalette,
  radius,
  spacing,
  typography,
  uiDensity,
} from '@/theme';
import { AppInput } from '../AppInput';
import { AppText } from '../AppText';
import { FloatingMaterial } from '../FloatingMaterial';

let mockIsIOS = false;
jest.mock('@/lib/platform', () =>
  Object.defineProperty({ ...jest.requireActual('@/lib/platform') }, 'IS_IOS', {
    get: () => mockIsIOS,
  }),
);

jest.mock('react-native/Libraries/Components/Pressable/Pressable', () => ({
  default: 'InputShell',
}));

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue' }) => unknown) => selector({ accent: 'blue' }),
}));

describe('AppInput field chrome', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockIsIOS = false;
  });

  it.each([lightPalette, darkPalette])(
    'keeps segment chrome transparent when focused in either theme',
    (colors) => {
      act(() => {
        renderer = create(
          <ThemeColorsContext.Provider value={colors}>
            <AppInput variant="segment" value="11" />
          </ThemeColorsContext.Provider>,
        );
      });
      const shell = () => renderer!.root.findByType(Pressable);
      expect(renderer!.root.findAllByType(FloatingMaterial)).toHaveLength(0);
      expect(shell().props.tabIndex).toBe(-1);
      expect(StyleSheet.flatten(renderer!.root.findByType(TextInput).props.style)).toMatchObject({
        minWidth: 0,
        width: '100%',
      });
      expect(shell().props.style.backgroundColor).toBe('transparent');
      act(() => {
        renderer!.root.findByType(TextInput).props.onFocus({});
      });
      expect(shell().props.style.backgroundColor).toBe('transparent');
      expect(
        StyleSheet.flatten(renderer!.root.findByType(TextInput).props.style).outlineWidth,
      ).toBe(0);
      act(() => {
        renderer!.root.findByType(TextInput).props.onBlur({});
      });
      expect(shell().props.style.backgroundColor).toBe('transparent');
    },
  );

  it.each([true, false])('focuses shell clicks only when editable is %s', (editable) => {
    const ref = createRef<TextInput>();
    act(() => {
      renderer = create(<AppInput ref={ref} multiline editable={editable} />, {
        createNodeMock: () => ({ focus: jest.fn() }),
      });
    });
    expect(ref.current).toBeTruthy();
    const focus = jest.spyOn(ref.current!, 'focus').mockImplementation(() => {});
    focus.mockClear();
    act(() => {
      renderer!.root.findByType(Pressable).props.onPress();
    });
    expect(focus).toHaveBeenCalledTimes(editable ? 1 : 0);
    expect(renderer!.root.findByType(Pressable).props.accessible).toBe(false);
  });

  it('renders supporting copy below the field as a muted caption', () => {
    act(() => {
      renderer = create(<AppInput description="Supporting copy" />);
    });

    const description = renderer!.root.findByType(AppText);
    expect(description.props).toMatchObject({ variant: 'caption', tone: 'muted' });
    expect(description.props.children).toBe('Supporting copy');
  });

  it('uses the same description slot and danger tone for an invalid field', () => {
    act(() => {
      renderer = create(<AppInput invalid description="Validation error" />);
    });

    expect(renderer!.root.findByType(AppText).props).toMatchObject({
      variant: 'caption',
      tone: 'danger',
      children: 'Validation error',
    });
  });

  it('renders a muted label above the input and uses it for accessibility', () => {
    act(() => {
      renderer = create(<AppInput label="Public key" description="Supporting copy" />);
    });

    const copy = renderer!.root.findAllByType(AppText);
    expect(copy.map((item) => item.props.children)).toEqual(['Public key', 'Supporting copy']);
    expect(copy[0].props).toMatchObject({ variant: 'caption', tone: 'muted' });
    expect(renderer!.root.findByType(TextInput).props.accessibilityLabel).toBe('Public key');
  });

  it('lets an error replace the description and mark the field invalid', () => {
    act(() => {
      renderer = create(<AppInput description="Supporting copy" error="Validation error" />);
    });

    const description = renderer!.root.findByType(AppText);
    expect(description.props).toMatchObject({
      tone: 'danger',
      children: 'Validation error',
    });
  });

  it('keeps a trailing action inside the shared field layout', () => {
    act(() => {
      renderer = create(<AppInput trailingAccessory={<View testID="field-action" />} />);
    });

    const action = renderer!.root.findByProps({ testID: 'field-action' });
    expect(action.parent?.props.style).toMatchObject({ gap: spacing.sm });
    expect(renderer!.root.findByType(TextInput)).toBeTruthy();
  });

  it('renders a compact action inside the input shell', () => {
    act(() => {
      renderer = create(<AppInput inputTrailingAccessory={<View testID="input-action" />} />);
    });

    const action = renderer!.root.findByProps({ testID: 'input-action' });
    expect(StyleSheet.flatten(action.parent?.props.style)).toMatchObject({ flexShrink: 0 });
  });

  it.each(['default', 'segment'] as const)(
    'centers and ellipsizes the %s placeholder with the editable font metrics',
    (variant) => {
      act(() => {
        renderer = create(<AppInput variant={variant} placeholder="A long placeholder" />);
      });

      const input = renderer!.root.findByType(TextInput);
      const placeholder = renderer!.root.findByType(AppText);

      expect(input.props).toMatchObject({
        multiline: false,
        numberOfLines: 1,
        accessibilityLabel: 'A long placeholder',
      });
      expect(input.props.placeholder).toBeUndefined();
      expect(placeholder.props).toMatchObject({
        children: 'A long placeholder',
        numberOfLines: 1,
        ellipsizeMode: 'tail',
        variant: variant === 'segment' ? 'title' : 'body',
        naturalLineHeight: !typography[variant === 'segment' ? 'title' : 'body'].fontFamily,
      });
      expect(placeholder.parent?.props.style).toMatchObject({
        insetBlock: 0,
        justifyContent: 'center',
      });
      const editableArea = renderer!.root
        .findAllByType(View)
        .find((view) => StyleSheet.flatten(view.props.style)?.minWidth === 0);
      expect(editableArea?.props.style).toMatchObject({
        alignSelf: 'stretch',
        alignItems: 'center',
      });

      act(() => {
        input.props.onChangeText('value');
      });

      expect(renderer!.root.findAllByType(AppText)).toHaveLength(0);
    },
  );

  it('preserves the requested line count for multiline fields', () => {
    act(() => {
      renderer = create(
        <AppInput multiline numberOfLines={4} placeholder="A multiline placeholder" />,
      );
    });

    expect(renderer!.root.findByType(TextInput).props).toMatchObject({
      multiline: true,
      numberOfLines: 4,
      placeholder: 'A multiline placeholder',
    });
    expect(renderer!.root.findByType(Pressable).props.style).toMatchObject({
      borderRadius: radius['2xl'],
      minHeight: uiDensity.multilineInputMinHeight,
    });
    expect(renderer!.root.findByType(FloatingMaterial).props.cornerRadius).toBe(radius['2xl']);
  });

  it.each([
    ['light', false],
    ['dark', false],
    ['light', true],
    ['dark', true],
  ] as const)(
    'keeps the expected field outlines in %s appearance (iOS: %s)',
    (appearance, isIOS) => {
      mockIsIOS = isIOS;
      const colors = appearance === 'light' ? lightPalette : darkPalette;
      const render = (invalid: boolean) => (
        <ThemeColorsContext.Provider value={colors}>
          <AppInput value="Example" invalid={invalid} />
        </ThemeColorsContext.Provider>
      );
      act(() => {
        renderer = create(render(false));
      });
      const material = renderer!.root.findByType(FloatingMaterial);
      const shell = renderer!.root.findByType(Pressable);
      expect(shell.props.style).toMatchObject({
        borderRadius: radius.full,
        backgroundColor: 'transparent',
        height: uiDensity.inputHeight,
      });
      expect(material.props.cornerRadius).toBe(radius.full);
      const hasOutline = (color: string) =>
        shell
          .findAllByType(View)
          .some(
            (view) =>
              view.props.pointerEvents === 'none' &&
              StyleSheet.flatten(view.props.style)?.borderColor === color,
          );
      expect(hasOutline(colors.accent)).toBe(false);
      act(() => {
        renderer!.root.findByType(TextInput).props.onFocus({});
      });
      expect(hasOutline(colors.accent)).toBe(!isIOS);
      act(() => {
        renderer!.update(render(true));
      });
      expect(hasOutline(colors.danger)).toBe(true);
      expect(hasOutline(colors.accent)).toBe(!isIOS);
      act(() => {
        renderer!.root.findByType(TextInput).props.onBlur({});
      });
      expect(hasOutline(colors.danger)).toBe(true);
      expect(hasOutline(colors.accent)).toBe(false);
      expect(material).toBe(renderer!.root.findByType(FloatingMaterial));
    },
  );

  it('aligns a centered placeholder with the editable text', () => {
    act(() => {
      renderer = create(<AppInput placeholder="22:00" style={[{ textAlign: 'center' }]} />);
    });

    expect(StyleSheet.flatten(renderer!.root.findByType(AppText).props.style)).toMatchObject({
      textAlign: 'center',
    });
    expect(StyleSheet.flatten(renderer!.root.findByType(TextInput).props.style)).toMatchObject({
      textAlign: 'center',
      paddingStart: 0,
      paddingEnd: 0,
    });
  });

  it('bounds the placeholder to the editable area before an inline action', () => {
    act(() => {
      renderer = create(
        <AppInput
          placeholder="A long placeholder"
          inputTrailingAccessory={<View testID="input-action" />}
        />,
      );
    });

    const editableArea = renderer!.root
      .findAllByType(View)
      .find((view) => StyleSheet.flatten(view.props.style)?.minWidth === 0)!;
    const placeholder = editableArea.findByType(AppText);

    expect(editableArea.findAllByType(TextInput)).toHaveLength(1);
    expect(editableArea.findAllByProps({ testID: 'input-action' })).toHaveLength(0);
    expect(StyleSheet.flatten(placeholder.parent?.props.style)).toMatchObject({
      insetInline: 0,
    });
  });
});

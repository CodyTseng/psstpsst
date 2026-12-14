import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';

import { darkPalette, lightPalette } from '@/theme';

import { InteractionOverlay } from '../InteractionOverlay';

const mockThemeState: {
  accent: 'blue';
  preference: 'light' | 'dark';
} = { accent: 'blue', preference: 'light' };

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: typeof mockThemeState) => unknown) => selector(mockThemeState),
}));

describe('InteractionOverlay', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    mockThemeState.preference = 'light';
  });

  it.each([
    ['light', lightPalette],
    ['dark', darkPalette],
  ] as const)('uses the shared theme overlay in %s mode', (scheme, palette) => {
    mockThemeState.preference = scheme;
    act(() => {
      renderer = create(<InteractionOverlay borderRadius={12} />);
    });

    expect(StyleSheet.flatten(renderer!.root.findByType(View).props.style)).toMatchObject({
      backgroundColor: palette.interactionOverlay,
      borderRadius: 12,
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      pointerEvents: 'none',
    });
  });
  it('insets the painted layer without changing the surrounding radius or hit target', () => {
    act(() => {
      renderer = create(<InteractionOverlay borderRadius={18} inset={2} />);
    });
    expect(StyleSheet.flatten(renderer!.root.findByType(View).props.style)).toMatchObject({
      top: 2,
      bottom: 2,
      left: 2,
      right: 2,
      borderRadius: 16,
      pointerEvents: 'none',
    });
  });

  it('paints the media resting color only as a rim around the active fill', () => {
    act(() => {
      renderer = create(
        <InteractionOverlay
          borderRadius={18}
          inset={2}
          color={darkPalette.overlayControlActive}
          restingColor={darkPalette.overlayControl}
        />,
      );
    });
    const [rim, center] = renderer!.root
      .findAllByType(View)
      .map((view) => StyleSheet.flatten(view.props.style));
    expect(rim).toMatchObject({
      borderWidth: 2,
      borderColor: darkPalette.overlayControl,
      pointerEvents: 'none',
    });
    expect(rim.backgroundColor).toBeUndefined();
    expect(center).toMatchObject({
      top: 2,
      left: 2,
      backgroundColor: darkPalette.overlayControlActive,
    });
  });
});

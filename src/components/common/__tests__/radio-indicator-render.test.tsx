import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import Svg, { Circle } from 'react-native-svg';

import { ThemeColorsContext } from '@/theme';
import { createThemePalettes } from '@/theme/palette';

import { SelectionDot } from '../SelectionDot';
import { RadioIndicator } from '../radio-indicator';

jest.mock('@/stores/theme.store', () => ({
  useThemeStore: (selector: (state: { accent: 'blue' }) => unknown) => selector({ accent: 'blue' }),
}));

describe('RadioIndicator', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
  });

  it.each(['light', 'dark'] as const)('keeps the ring and dot visible on %s surfaces', (mode) => {
    const base = createThemePalettes('blue')[mode];
    const lowContrast = createThemePalettes(base.background as `#${string}`)[mode];
    for (const palette of [base, lowContrast]) {
      act(() => {
        renderer = create(
          <ThemeColorsContext.Provider value={palette}>
            <SelectionDot selected />
          </ThemeColorsContext.Provider>,
        );
      });
      const [ring, dot] = renderer!.root.findByType(Svg).findAllByType(Circle);
      const color = ring.props.stroke;
      expect(dot.props.fill).toBe(color);
      if (palette === base) expect(color).toBe(base.accent);
      expect(color).not.toBe(base.background);
      act(() => renderer!.unmount());
    }
  });

  it('renders an empty ring when unselected', () => {
    act(() => {
      renderer = create(<RadioIndicator selected={false} />);
    });

    const svg = renderer!.root.findByType(Svg);
    expect(svg.props).toMatchObject({ width: 22, height: 22, viewBox: '0 0 22 22' });
    expect(svg.findByType(Circle).props).toMatchObject({
      cx: 11,
      cy: 11,
      r: 10,
      strokeWidth: 2,
      fill: 'none',
    });
  });

  it('draws both circles around one centre without separate pixel rounding', () => {
    act(() => {
      renderer = create(<RadioIndicator selected />);
    });

    const svg = renderer!.root.findByType(Svg);
    expect(svg.props).toMatchObject({ width: 22, height: 22, viewBox: '0 0 22 22' });
    const [ring, dot] = svg.findAllByType(Circle);
    expect(ring.props).toMatchObject({ cx: 11, cy: 11, r: 10, strokeWidth: 2, fill: 'none' });
    expect(dot.props).toMatchObject({ cx: ring.props.cx, cy: ring.props.cy, r: 5 });
  });
});

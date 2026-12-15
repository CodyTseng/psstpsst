import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { LinearGradient, Stop } from 'react-native-svg';

import { ChromeBackdrop } from '../ChromeBackdrop';
import { ChromeBlurTarget } from '../ChromeBlurTarget';
import { EdgeFade } from '../EdgeFade';
import * as platform from '@/lib/platform';
import { spacing } from '@/theme';
import { ChromeEdgeBlur } from '../ChromeEdgeBlur.web';

let mockIsRTL = false;
let mockCanBlur = true;
let mockScheme: 'light' | 'dark' = 'light';

jest.mock('../ChromeEdgeBlur', () => ({
  ChromeEdgeBlur: () => null,
  useChromeEdgeBlurAvailable: () => mockCanBlur,
}));

// The Android preset resolves the mock above to the platform file itself.
const { ChromeEdgeBlur: AndroidChromeEdgeBlur } = jest.requireActual<
  typeof import('../ChromeEdgeBlur.android')
>('../ChromeEdgeBlur.android');

jest.mock('expo-blur', () => ({ BlurView: () => null }));

jest.mock('@/theme', () => ({
  spacing: { sm: 8, lg: 16 },
  useThemeColors: () => ({ background: '#09090b' }),
  useEffectiveColorScheme: () => mockScheme,
}));

jest.mock('@/i18n/direction', () => ({
  useIsRTL: () => mockIsRTL,
}));

describe('EdgeFade logical positioning', () => {
  let renderer: ReactTestRenderer | undefined;

  afterEach(() => {
    act(() => renderer?.unmount());
    renderer = undefined;
    jest.restoreAllMocks();
    mockIsRTL = false;
    mockCanBlur = true;
    mockScheme = 'light';
  });

  it.each([
    { isRTL: false, edge: 'start' as const, left: 0, right: undefined },
    { isRTL: false, edge: 'end' as const, left: undefined, right: 0 },
    { isRTL: true, edge: 'start' as const, left: undefined, right: 0 },
    { isRTL: true, edge: 'end' as const, left: 0, right: undefined },
  ])('pins $edge to the resolved physical edge when RTL is $isRTL', (expected) => {
    mockIsRTL = expected.isRTL;
    act(() => {
      renderer = create(<EdgeFade edge={expected.edge} color="#000" width={48} />);
    });

    const style = StyleSheet.flatten(renderer!.root.findByType(Svg).props.style);
    expect(style.left).toBe(expected.left);
    expect(style.right).toBe(expected.right);
    expect(style).not.toHaveProperty('start');
    expect(style).not.toHaveProperty('end');
  });

  it.each([true, false])(
    'keeps the bottom tint translucent and local to the row (blur: %s)',
    (canBlur) => {
      mockCanBlur = canBlur;
      act(() => {
        renderer = create(<ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={60} />);
      });
      const svg = renderer!.root.findByType(Svg);
      expect(svg.props.height).toBe(60);
      expect(StyleSheet.flatten(svg.props.style).bottom).toBe(0);
      expect(svg.findByType(LinearGradient).props).toMatchObject({ y1: '1', y2: '0' });
      const peak = svg.findAllByType(Stop)[0].props.stopOpacity;
      expect(peak).toBeGreaterThan(0);
      expect(peak).toBeLessThan(canBlur ? 0.7 : 0.9);
    },
  );

  it.each(['top', 'bottom'] as const)(
    'keeps Android blur strong behind the controls before fading from the %s edge',
    (edge) => {
      act(() => {
        renderer = create(
          <EdgeFade edge={edge} color="#000" height={60} profile="androidBlurMask" />,
        );
      });
      const stops = renderer!.root.findAllByType(Stop);
      const opacities = stops.map((stop) => stop.props.stopOpacity as number);
      expect(opacities[0]).toBe(1);
      const titleStop = stops.find((stop) => stop.props.offset === 0.7);
      expect(titleStop?.props.stopOpacity).toBe(0.85);
      expect(opacities.at(-1)).toBe(0);
      expect(
        opacities.every((opacity, index) => index === 0 || opacity <= opacities[index - 1]),
      ).toBe(true);
      expect(stops.at(-2)?.props.stopOpacity).toBeLessThan(0.1);
    },
  );

  it.each([
    ['iOS', 'light'],
    ['iOS', 'dark'],
    ['Android', 'light'],
    ['Android', 'dark'],
    ['Electron', 'light'],
    ['Electron', 'dark'],
  ] as const)('keeps %s %s content visible under both floating rows', (runtime, scheme) => {
    jest.replaceProperty(platform, 'IS_IOS', runtime === 'iOS');
    jest.replaceProperty(platform, 'IS_ANDROID', runtime === 'Android');
    jest.replaceProperty(platform, 'IS_ELECTRON', runtime === 'Electron');
    mockScheme = scheme;
    const rows = (
      <>
        <ChromeBackdrop scrollbarOcclusion="top" floatingFadeHeight={110} />
        <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={52} />
      </>
    );
    act(() => {
      renderer = create(rows);
    });
    const [top, bottom] = renderer!.root.findAllByType(EdgeFade);
    expect(top.props.height).toBe(110 + (runtime === 'iOS' ? spacing.lg : spacing.sm));
    expect(bottom.props).toMatchObject({
      height: 52,
      profile: top.props.profile,
    });
    const topStops = top.findAllByType(Stop);
    const bottomStops = bottom.findAllByType(Stop);
    expect(bottomStops.map((stop) => stop.props.offset)).toEqual(
      topStops.map((stop) => stop.props.offset),
    );
    bottomStops.forEach((stop, index) => {
      expect(stop.props.stopOpacity).toBe(topStops[index].props.stopOpacity);
    });
    for (const fade of [top, bottom]) {
      const opacity = fade.findAllByType(Stop).map((stop) => stop.props.stopOpacity as number);
      expect(opacity[0]).toBe(0.64);
      expect(opacity.at(-3)).toBeLessThan(0.05);
      expect(opacity.every((value, i) => !i || opacity[i - 1] - value < 0.13)).toBe(true);
      expect(opacity.every((value, i) => !i || value < opacity[i - 1])).toBe(true);
      expect(opacity.at(-1)).toBe(0);
    }
  });

  it('pins the fixed fade to the bottom while the scrollbar frame fills its parent', () => {
    act(() => {
      renderer = create(<ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={48} />);
    });
    const fade = renderer!.root.findByType(EdgeFade);
    expect(fade.findByType(Svg).props.height).toBe(48);
    const [frame, artwork] = renderer!.root.findAllByType(View);
    expect(StyleSheet.flatten(artwork.props.style)).toMatchObject({ bottom: 0, height: 48 });
    expect(StyleSheet.flatten(frame.props.style)).toMatchObject({ top: 0, bottom: 0 });
  });

  it.each([true, false])(
    'pins the top fade to the screen edge without a solid strip (blur: %s)',
    (canBlur) => {
      mockCanBlur = canBlur;
      act(() => {
        renderer = create(<ChromeBackdrop scrollbarOcclusion="top" floatingFadeHeight={100} />);
      });
      const layers = renderer!.root
        .findAllByType(View)
        .map((node) => StyleSheet.flatten(node.props.style));
      expect(layers.some((layer) => layer.backgroundColor)).toBe(false);
      expect(layers.at(-1)).toMatchObject({
        position: 'absolute',
        top: 0,
        height: canBlur ? 100 + (platform.IS_IOS ? spacing.lg : spacing.sm) : 100,
      });
    },
  );

  it('extends the top artwork past its header when blur is available', () => {
    jest.replaceProperty(platform, 'IS_IOS', false);
    const props = { scrollbarOcclusion: 'top', floatingFadeHeight: 100 } as const;
    act(() => {
      renderer = create(<ChromeBackdrop {...props} />);
    });
    expect(renderer!.root.findByType(EdgeFade).props).toMatchObject({
      height: 100 + spacing.sm,
      profile: 'blurTint',
    });

    mockCanBlur = false;
    act(() => {
      renderer!.update(<ChromeBackdrop {...props} />);
    });
    expect(renderer!.root.findByType(EdgeFade).props).toMatchObject({
      height: 100,
      profile: 'headerFallback',
    });
  });

  it('keeps scrolling text behind the title subdued without blur', () => {
    mockCanBlur = false;
    const height = 59 + 56;
    act(() => {
      renderer = create(<ChromeBackdrop scrollbarOcclusion="top" floatingFadeHeight={height} />);
    });
    const stops = renderer!.root.findAllByType(Stop).map((stop) => stop.props);
    const center = (59 + 56 / 2) / height;
    const next = stops.findIndex((stop) => stop.offset >= center);
    const a = stops[next - 1];
    const b = stops[next];
    const fraction = (center - a.offset) / (b.offset - a.offset);
    expect(a.stopOpacity + fraction * (b.stopOpacity - a.stopOpacity)).toBeGreaterThanOrEqual(0.78);
    expect(stops.at(-1)?.stopOpacity).toBe(0);
  });

  it('omits native material where the title area contains only the page background', () => {
    act(() => {
      renderer = create(
        <ChromeBackdrop frosted={false} scrollbarOcclusion="top" floatingFadeHeight={100} />,
      );
    });
    expect(renderer!.root.findByType(EdgeFade).props).toMatchObject({
      height: 100,
      profile: 'headerFallback',
    });
  });

  it('keeps Android dark material under the same mirrored tint', () => {
    jest.replaceProperty(platform, 'IS_IOS', false);
    jest.replaceProperty(platform, 'IS_ANDROID', true);
    mockScheme = 'dark';
    act(() => {
      renderer = create(
        <>
          <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={60} />
          <ChromeBlurTarget.Provider value={{ current: null }}>
            <AndroidChromeEdgeBlur edge="bottom" height={60} />
          </ChromeBlurTarget.Provider>
        </>,
      );
    });
    expect(renderer!.root.findAllByType(EdgeFade)[0].props).toMatchObject({
      height: 60,
      profile: 'blurTint',
    });
    expect(renderer!.root.findByType(BlurView).props).toMatchObject({
      intensity: 24,
      blurReductionFactor: 3,
      tint: 'systemChromeMaterialDark',
    });
  });

  it('renders one masked Android blur at the top only when a target is available', () => {
    const topBlur = <AndroidChromeEdgeBlur edge="top" height={100} />;
    act(() => {
      renderer = create(topBlur);
    });
    expect(renderer!.root.findAllByType(BlurView)).toHaveLength(0);

    const target = { current: null };
    act(() => {
      renderer!.update(
        <ChromeBlurTarget.Provider value={target}>{topBlur}</ChromeBlurTarget.Provider>,
      );
    });
    expect(renderer!.root.findByType(BlurView).props).toMatchObject({
      blurTarget: target,
      intensity: 24,
      blurReductionFactor: 3,
      tint: 'default',
    });
  });

  it.each(['top', 'bottom'] as const)(
    'blends progressively weaker web blur away from the %s edge',
    (edge) => {
      act(() => {
        renderer = create(<ChromeEdgeBlur edge={edge} height={100} />);
      });
      const styles = renderer!.root
        .findAll((node) => node.type === 'div')
        .map((node) => node.props.style);
      expect(styles).toHaveLength(1);
      expect(styles[0]).toMatchObject({
        backdropFilter: 'blur(3px)',
        inset: 0,
        pointerEvents: 'none',
      });
      const inward = edge === 'top' ? 'bottom' : 'top';
      expect(styles[0].maskImage).toContain(`linear-gradient(to ${inward}, #000`);

      act(() => {
        renderer!.update(<EdgeFade edge={edge} color="#000" height={100} profile="blurTint" />);
      });
      expect(renderer!.root.findByType(LinearGradient).props).toMatchObject({
        y1: edge === 'top' ? '0' : '1',
      });
      const stops = renderer!.root.findAllByType(Stop);
      expect(stops[0].props.stopOpacity).toBe(1);
      expect(stops[1].props.stopOpacity).toBeLessThan(1);
      expect(stops.at(-2)?.props.stopOpacity).toBeLessThan(0.1);
      expect(stops.at(-1)?.props.stopOpacity).toBe(0);
    },
  );
});

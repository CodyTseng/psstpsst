import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { LinearGradient, Stop } from 'react-native-svg';

import { ChromeBackdrop, PageFooterBackdrop } from '../ChromeBackdrop';
import { ReportHeaderFade } from '../scroll-indicator';
import { ChromeBlurTarget } from '../ChromeBlurTarget';
import { EdgeFade } from '../EdgeFade';
import * as platform from '@/lib/platform';
import { spacing } from '@/theme';
import { ChromeEdgeBlur as LiveBlur } from '../ChromeEdgeBlur';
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
    jest.useRealTimers();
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

  it.each([true, false])('uses the bottom tint only as a fallback (blur: %s)', (canBlur) => {
    mockCanBlur = canBlur;
    act(() => {
      renderer = create(<ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={60} />);
    });
    if (canBlur) {
      expect(renderer!.root.findAllByType(Svg)).toHaveLength(0);
      expect(renderer!.root.findByType(LiveBlur).props).toMatchObject({
        edge: 'bottom',
        height: 60,
      });
      return;
    }
    const svg = renderer!.root.findByType(Svg);
    expect(svg.props.height).toBe(60);
    expect(StyleSheet.flatten(svg.props.style).bottom).toBe(0);
    expect(svg.findByType(LinearGradient).props).toMatchObject({ y1: '1', y2: '0' });
    const peak = svg.findAllByType(Stop)[0].props.stopOpacity;
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThan(0.9);
  });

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
    ['Android', true],
    ['Android', false],
    ['iOS', false],
  ] as const)('refreshes only the %s layer on pane width changes (blur: %s)', (runtime, blur) => {
    jest.useFakeTimers();
    mockCanBlur = blur;
    jest.replaceProperty(platform, 'IS_ANDROID', runtime === 'Android');
    jest.replaceProperty(platform, 'IS_IOS', runtime === 'iOS');
    act(() => {
      renderer = create(<ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={52} />);
    });
    const layer = () =>
      blur ? renderer!.root.findByType(LiveBlur) : renderer!.root.findByType(EdgeFade);
    const frame = layer().parent!;
    const resize = (width: number) => {
      act(() => {
        frame.props.onLayout({ nativeEvent: { layout: { width } } });
      });
    };
    const advance = (ms: number) => {
      act(() => {
        jest.advanceTimersByTime(ms);
      });
    };
    const first = layer();
    resize(412);
    resize(412);
    advance(100);
    expect(layer()).toBe(first);
    for (let i = 1; i <= 30; i++) {
      resize(412 + i * 5);
      advance(16);
    }
    expect(layer()).toBe(first);
    advance(100);
    const expanded = layer();
    expect(expanded).not.toBe(first);
    resize(412);
    advance(100);
    expect(layer()).not.toBe(expanded);
    expect(layer().parent).toBe(frame);
  });

  it.each([
    ['iOS', 'light'],
    ['iOS', 'dark'],
    ['Android', 'light'],
    ['Android', 'dark'],
    ['Electron', 'light'],
    ['Electron', 'dark'],
  ] as const)('keeps %s %s conversation blur at both edges', (runtime, scheme) => {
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
    expect(renderer!.root.findAllByType(EdgeFade)).toHaveLength(0);
    expect(renderer!.root.findAllByType(LiveBlur).map((layer) => layer.props)).toEqual([
      { edge: 'top', height: 110 + (runtime === 'iOS' ? spacing.lg : spacing.sm) },
      { edge: 'bottom', height: 52 },
    ]);
  });

  it('updates the scrollbar boundary when blur switches to the shorter fade', () => {
    jest.replaceProperty(platform, 'IS_IOS', true);
    jest.replaceProperty(platform, 'IS_ELECTRON', false);
    const report = jest.fn();
    const header = () => (
      <ReportHeaderFade.Provider value={report}>
        <ChromeBackdrop scrollbarOcclusion="top" floatingFadeHeight={100} />
      </ReportHeaderFade.Provider>
    );
    act(() => {
      renderer = create(header());
    });
    expect(report).toHaveBeenLastCalledWith(116);
    mockCanBlur = false;
    act(() => {
      renderer!.update(header());
    });
    expect(report).toHaveBeenLastCalledWith(100);
    act(() => {
      renderer!.update(<></>);
    });
    expect(report).toHaveBeenLastCalledWith(0);
  });

  it.each(['Android', 'Electron', 'iOS', 'Web'])(
    'applies the %s page footer policy without changing scrollbar clearance',
    (runtime) => {
      jest.replaceProperty(platform, 'IS_IOS', runtime === 'iOS');
      jest.replaceProperty(platform, 'IS_ANDROID', runtime === 'Android');
      jest.replaceProperty(platform, 'IS_ELECTRON', runtime === 'Electron');
      act(() => {
        renderer = create(<PageFooterBackdrop height={52} />);
      });
      expect(renderer!.root.findAllByType(EdgeFade)).toHaveLength(0);
      if (runtime === 'Android') {
        expect(renderer!.toJSON()).toBeNull();
      } else if (runtime === 'Electron') {
        expect(renderer!.root.findAllByType(LiveBlur)).toHaveLength(0);
        expect(renderer!.root.findByType(View).props.dataSet).toEqual({
          psstpsstScrollbarOcclusion: 'bottom',
        });
      } else {
        expect(renderer!.root.findByType(LiveBlur).props).toMatchObject({
          edge: 'bottom',
          height: 52,
        });
      }
    },
  );

  it('pins the fixed fade to the bottom while the scrollbar frame fills its parent', () => {
    mockCanBlur = false;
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
    expect(renderer!.root.findByType(LiveBlur).props.height).toBe(100 + spacing.sm);
    expect(renderer!.root.findAllByType(EdgeFade)).toHaveLength(0);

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

  it('retains the Android blur radius with a transparent Expo overlay', () => {
    act(() => {
      renderer = create(
        <ChromeBlurTarget.Provider value={{ current: null }}>
          <AndroidChromeEdgeBlur edge="bottom" height={60} />
        </ChromeBlurTarget.Provider>,
      );
    });
    const { intensity, blurReductionFactor, tint } = renderer!.root.findByType(BlurView).props;
    expect(tint).toBe('default');
    expect(intensity / blurReductionFactor).toBe(8);
    expect(Math.trunc(((255 * intensity) / 100) * 0.44)).toBe(0);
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
      blurMethod: 'dimezisBlurViewSdk31Plus',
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

      expect(styles[0].backgroundColor).toBeUndefined();
    },
  );
});

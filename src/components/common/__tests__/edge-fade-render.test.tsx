import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { BlurView } from 'expo-blur';
import Svg, { LinearGradient, Rect, Stop } from 'react-native-svg';

import { ChromeBackdrop } from '../ChromeBackdrop';
import { ChromeBlurTarget } from '../ChromeBlurTarget';
import { ChromeEdgeBlur as AndroidChromeEdgeBlur } from '../ChromeEdgeBlur.android';
import { EdgeFade } from '../EdgeFade';
import { spacing } from '@/theme';
import { ChromeEdgeBlur } from '../ChromeEdgeBlur.web';

let mockIsRTL = false;
let mockCanBlur = true;
let mockScheme: 'light' | 'dark' = 'light';

jest.mock('../ChromeEdgeBlur', () => ({
  ChromeEdgeBlur: () => null,
  useChromeEdgeBlurAvailable: () => mockCanBlur,
}));

jest.mock('expo-blur', () => ({ BlurView: () => null }));

jest.mock('@/theme', () => ({
  spacing: { sm: 8 },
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

  it.each(['blurTint', 'floatingChrome'] as const)(
    'paints the %s bottom fade and the solid panel in the same rectangle',
    profile => {
      act(() => { renderer = create(<EdgeFade edge="bottom" color="#123456" height={60} profile={profile} fillBelow />); });
      const svg = renderer!.root.findByType(Svg);
      expect(svg.props.height).toBe('100%');
      expect(StyleSheet.flatten(svg.props.style).top).toBe(0);
      expect(svg.findByType(LinearGradient).props).toMatchObject({ gradientUnits: 'userSpaceOnUse', y1: 60, y2: '0' });
      expect(svg.findByType(Rect).props).toMatchObject({ height: '100%', width: '100%' });
      expect(svg.findAllByType(Stop)[0].props.stopOpacity).toBe(1);
    },
  );

  it.each(['androidBlurMask', 'denseBlurTint'] as const)(
    'eases the Android %s between its opaque and transparent ends',
    profile => {
      act(() => { renderer = create(<EdgeFade edge="bottom" color="#000" height={60} profile={profile} />); });
      const stops = renderer!.root.findAllByType(Stop);
      const opacities = stops.map(stop => stop.props.stopOpacity as number);
      expect(opacities[0]).toBe(1);
      expect(opacities.at(-1)).toBe(0);
      expect(opacities.every((opacity, index) => index === 0 || opacity <= opacities[index - 1])).toBe(true);
      expect(stops.at(-2)?.props.stopOpacity).toBeLessThan(0.05);
    },
  );

  it('extends only the top artwork past its header when blur is available', () => {
    const props = { scrollbarOcclusion: 'top', floatingFadeHeight: 100 } as const;
    act(() => { renderer = create(<ChromeBackdrop {...props} />); });
    expect(renderer!.root.findByType(EdgeFade).props)
      .toMatchObject({ height: 100 + spacing.sm, profile: 'topBlurTint' });

    mockCanBlur = false;
    act(() => { renderer!.update(<ChromeBackdrop {...props} />); });
    expect(renderer!.root.findByType(EdgeFade).props)
      .toMatchObject({ height: 100, profile: 'floatingTopChrome' });
  });

  it('omits native material where the title area contains only the page background', () => {
    act(() => {
      renderer = create(<ChromeBackdrop frosted={false} scrollbarOcclusion="top" floatingFadeHeight={100} />);
    });
    expect(renderer!.root.findByType(EdgeFade).props)
      .toMatchObject({ height: 100, profile: 'floatingTopChrome' });
  });

  it('uses a denser bottom tint and Android dark material for dark chrome', () => {
    mockScheme = 'dark';
    act(() => { renderer = create(<>
      <ChromeBackdrop scrollbarOcclusion="bottom" floatingFadeHeight={60} />
      <ChromeBlurTarget.Provider value={{ current: null }}>
        <AndroidChromeEdgeBlur edge="bottom" height={60} />
      </ChromeBlurTarget.Provider>
    </>); });
    expect(renderer!.root.findAllByType(EdgeFade)[0].props)
      .toMatchObject({ height: 60, profile: 'denseBlurTint', fillBelow: true });
    expect(renderer!.root.findByType(BlurView).props)
      .toMatchObject({ intensity: 24, tint: 'systemChromeMaterialDark' });
  });

  it('renders one masked Android blur at the top only when a target is available', () => {
    const topBlur = <AndroidChromeEdgeBlur edge="top" height={100} />;
    act(() => { renderer = create(topBlur); });
    expect(renderer!.root.findAllByType(BlurView)).toHaveLength(0);

    const target = { current: null };
    act(() => { renderer!.update(<ChromeBlurTarget.Provider value={target}>{topBlur}</ChromeBlurTarget.Provider>); });
    expect(renderer!.root.findByType(BlurView).props)
      .toMatchObject({ blurTarget: target, intensity: 24, tint: 'default' });
  });

  it.each(['top', 'bottom'] as const)('blends progressively weaker web blur away from the %s edge', edge => {
    act(() => { renderer = create(<ChromeEdgeBlur edge={edge} height={100} />); });
    const styles = renderer!.root.findAll(node => node.type === 'div').map(node => node.props.style);
    expect(styles.map(style => style.backdropFilter)).toEqual(['blur(4px)', 'blur(10px)', 'blur(18px)']);
    expect(styles.map(style => style.height)).toEqual(edge === 'top' ? ['100%', '89%', '76%'] : ['100%', '78%', '52%']);
    const inward = edge === 'top' ? 'bottom' : 'top';
    expect(styles.every(style => style[edge] === 0 && style.maskImage.startsWith(`linear-gradient(to ${inward}`))).toBe(true);

    act(() => { renderer!.update(<EdgeFade edge={edge} color="#000" height={100} profile={edge === 'top' ? 'topBlurTint' : 'blurTint'} />); });
    expect(renderer!.root.findByType(LinearGradient).props).toMatchObject({ y1: edge === 'top' ? '0' : '1' });
    const stops = renderer!.root.findAllByType(Stop);
    expect(stops[0].props.stopOpacity).toBe(1);
    if (edge === 'bottom') {
      expect(stops[1].props).toMatchObject({ offset: 0.06, stopOpacity: 1 });
    } else {
      expect(stops.at(-2)?.props).toMatchObject({ offset: 0.98, stopOpacity: 0.004 });
      expect(styles.every(style => style.maskImage.includes('rgba(0, 0, 0, 0.04) 88%'))).toBe(true);
    }
    expect(stops.at(-1)?.props.stopOpacity).toBe(0);
  });
});

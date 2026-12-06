import { useId } from 'react';
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from 'react-native-svg';

import { useIsRTL } from '@/i18n/direction';

import { softBlurMaskStops } from './chrome-edge-blur';

type VerticalProps = {
  /** The colour to fade **from** — opaque at the edge, transparent inward. Match
   * the surface the scrolling content sits on (e.g. `c.background` on a screen,
   * `c.sheetBackground` inside a sheet) so content dissolves into it. */
  color: string;
  /** Fade height in px. */
  height: number;
  /** Keep more of the page colour beneath floating controls. */
  profile?: keyof typeof profileStops;
  width?: never;
} & (
  | { edge: 'top'; fillBelow?: never }
  | {
      edge: 'bottom';
      /** Extend the gradient as a solid fill below `height`. */
      fillBelow?: boolean;
    }
);

type HorizontalProps = {
  /** Which logical edge to pin the fade to. */
  edge: 'start' | 'end';
  /** The colour to fade from — opaque at the edge, transparent inward. */
  color: string;
  /** Fade width in px. */
  width: number;
  height?: never;
  profile?: never;
  /** Reverse the default opaque-edge to transparent-inward direction. */
  reverse?: boolean;
};

type Props = VerticalProps | HorizontalProps;

const floatingChromeStops = [
  [0.25, 0.96],
  [0.55, 0.78],
  [0.82, 0.32],
] as const;

const floatingTopChromeStops = [
  [0.32, 0.99],
  [0.66, 0.92],
  [0.83, 0.70],
  [0.94, 0.26],
] as const;

const profileStops = {
  floatingChrome: floatingChromeStops,
  floatingTopChrome: floatingTopChromeStops,
  blurTint: [[0.06, 1], [0.32, 0.61], [0.68, 0.25], [0.94, 0.04]],
  topBlurTint: [[0.18, 0.99], [0.34, 0.94], [0.49, 0.78], [0.64, 0.49],
    [0.76, 0.25], [0.86, 0.10], [0.94, 0.025], [0.98, 0.004]],
  blurMask: [[0.24, 1]],
  androidBlurMask: softBlurMaskStops,
  denseBlurTint: [[0.06, 1], [0.18, 0.96], [0.33, 0.81], [0.50, 0.56],
    [0.67, 0.29], [0.82, 0.10], [0.93, 0.02]],
} as const;

/**
 * A fade pinned to one edge of a scroll area — opaque at the edge, transparent
 * inward — so content dissolves into the background instead of being
 * hard-clipped. (DESIGN §8.)
 *
 * Place it as the **last child** of a `position: relative` box that wraps the
 * scroll view (absolute, so it overlays the scroll's edge), and **pad the scroll
 * content by `height`** at that end so the first/last item can still clear the
 * fade at rest. A `react-native-svg` gradient; `pointerEvents` off.
 */
export function EdgeFade(props: Props) {
  const isRTL = useIsRTL();
  const { edge, color } = props;
  const horizontal = edge === 'start' || edge === 'end';
  const fillBelow = props.edge === 'bottom' && props.fillBelow;
  const fadeSize = horizontal
    ? (props as HorizontalProps).width
    : (props as VerticalProps).height;
  const edgeAtLeft =
    horizontal && (edge === 'start') !== isRTL;
  const reverse = horizontal && (props as HorizontalProps).reverse === true;
  const opaqueAtLeft = horizontal && (reverse ? !edgeAtLeft : edgeAtLeft);
  const edgeOpacity = !horizontal || opaqueAtLeft ? 1 : 0;
  const stops = [
    [0, edgeOpacity],
    ...(props.profile ? profileStops[props.profile] : []),
    [1, horizontal ? 1 - edgeOpacity : 0],
  ];
  // Unique per instance so two fades (or two screens) never share a gradient id;
  // strip the colons `useId` emits, which aren't valid in an SVG `url(#…)` ref.
  const id = `edge-fade-${edge}-${useId().replace(/:/g, '')}`;
  return (
    <Svg
      width={horizontal ? fadeSize : '100%'}
      height={horizontal || fillBelow ? '100%' : fadeSize}
      style={{
        position: 'absolute',
        // Resolve logical horizontal edges to physical coordinates here. RN Web
        // maps `start`/`end` from the native I18nManager direction, which can
        // differ from the app language after an in-place language switch.
        left: horizontal ? (edgeAtLeft ? 0 : undefined) : 0,
        right: horizontal ? (edgeAtLeft ? undefined : 0) : 0,
        top: edge === 'top' || fillBelow ? 0 : undefined,
        bottom: edge === 'bottom' ? 0 : undefined,
        ...(horizontal ? { top: 0, bottom: 0 } : undefined),
        pointerEvents: 'none',
      }}
    >
      <Defs>
        <SvgGradient
          id={id}
          x1={horizontal ? '0%' : '0'}
          gradientUnits={fillBelow ? 'userSpaceOnUse' : undefined}
          y1={fillBelow ? fadeSize : horizontal || edge === 'top' ? '0' : '1'}
          x2={horizontal ? '100%' : '0'}
          y2={horizontal ? '0' : edge === 'top' ? '1' : '0'}
        >
          {stops.map(([offset, opacity]) => (
            <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
          ))}
        </SvgGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

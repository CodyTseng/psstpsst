import { useId } from 'react';
import Svg, { Defs, LinearGradient as SvgGradient, Rect, Stop } from 'react-native-svg';

import { useIsRTL } from '@/i18n/direction';

type VerticalProps = {
  /** The colour to fade **from** — opaque at the edge, transparent inward. Match
   * the surface the scrolling content sits on (e.g. `c.background` on a screen,
   * `c.sheetBackground` inside a sheet) so content dissolves into it. */
  color: string;
  height: number;
  /** Curve used for a floating control backdrop or its blur mask. */
  profile?: keyof typeof profileStops;
  /** Scale only the tint, leaving the blur mask at full strength. */
  strength?: number;
  width?: never;
  edge: 'top' | 'bottom';
};

type HorizontalProps = {
  /** Which logical edge to pin the fade to. */
  edge: 'start' | 'end';
  /** The colour to fade from — opaque at the edge, transparent inward. */
  color: string;
  /** Fade width in px. */
  width: number;
  height?: never;
  profile?: never;
  strength?: never;
  /** Reverse the default opaque-edge to transparent-inward direction. */
  reverse?: boolean;
};

type Props = VerticalProps | HorizontalProps;

const profileStops = {
  // Without blur, the page tint alone must separate the title from scrolling text.
  headerFallback: [
    [0.32, 0.99],
    [0.66, 0.92],
    [0.83, 0.7],
    [0.94, 0.26],
  ],
  // The colour eases in more slowly than the blur, especially over bright media.
  blurTint: [
    [0.1, 0.97],
    [0.2, 0.92],
    [0.3, 0.86],
    [0.4, 0.78],
    [0.5, 0.68],
    [0.6, 0.55],
    [0.7, 0.38],
    [0.8, 0.19],
    [0.9, 0.05],
    [0.95, 0.01],
  ],
  // Hold the blur behind the title so sharp text only reappears below it.
  androidBlurMask: [
    [0.4, 0.99],
    [0.55, 0.97],
    [0.65, 0.92],
    [0.7, 0.85],
    [0.75, 0.73],
    [0.8, 0.55],
    [0.85, 0.35],
    [0.9, 0.16],
    [0.95, 0.04],
  ],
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
  const { edge, color, strength = 1 } = props;
  const horizontal = edge === 'start' || edge === 'end';
  const fadeSize = horizontal ? (props as HorizontalProps).width : (props as VerticalProps).height;
  const edgeAtLeft = horizontal && (edge === 'start') !== isRTL;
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
      height={horizontal ? '100%' : fadeSize}
      style={{
        position: 'absolute',
        // Resolve logical horizontal edges to physical coordinates here. RN Web
        // maps `start`/`end` from the native I18nManager direction, which can
        // differ from the app language after an in-place language switch.
        left: horizontal ? (edgeAtLeft ? 0 : undefined) : 0,
        right: horizontal ? (edgeAtLeft ? undefined : 0) : 0,
        top: edge === 'top' ? 0 : undefined,
        bottom: edge === 'bottom' ? 0 : undefined,
        ...(horizontal ? { top: 0, bottom: 0 } : undefined),
        pointerEvents: 'none',
      }}
    >
      <Defs>
        <SvgGradient
          id={id}
          x1={horizontal ? '0%' : '0'}
          y1={horizontal || edge === 'top' ? '0' : '1'}
          x2={horizontal ? '100%' : '0'}
          y2={horizontal ? '0' : edge === 'top' ? '1' : '0'}
        >
          {stops.map(([offset, opacity]) => (
            <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity * strength} />
          ))}
        </SvgGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

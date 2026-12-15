import { IS_WEB } from '@/lib/platform';
import { useContext } from 'react';
import Svg, { Circle } from 'react-native-svg';

import { useThemeColors } from '@/theme';
import { selectionMarkerColor } from '@/theme/accents';

import { ListGroupContext } from './list-group-context';

const RADIO_SIZE = 22;
const CENTER = RADIO_SIZE / 2;
const STROKE_WIDTH = 2;
const decorativeProps = IS_WEB
  ? ({ 'aria-hidden': true, style: { pointerEvents: 'none' } } as const)
  : ({
      accessibilityElementsHidden: true,
      importantForAccessibility: 'no-hide-descendants',
      pointerEvents: 'none',
    } as const);

/** Shared selection marker. The owning row determines how selection works. */
export function RadioIndicator({ selected }: { selected: boolean }) {
  const c = useThemeColors();
  const grouped = useContext(ListGroupContext);
  const color = selected
    ? selectionMarkerColor(
        c.accent,
        c.floatingBackdrop ?? c.surfaceElevated,
        grouped && c.floatingBackdrop ? c.insetFill : undefined,
      )
    : c.textMuted;

  // A single viewport keeps both centres aligned at fractional pixel densities.
  return (
    <Svg
      width={RADIO_SIZE}
      height={RADIO_SIZE}
      viewBox={`0 0 ${RADIO_SIZE} ${RADIO_SIZE}`}
      {...decorativeProps}
    >
      <Circle
        cx={CENTER}
        cy={CENTER}
        r={CENTER - STROKE_WIDTH / 2}
        fill="none"
        stroke={color}
        strokeWidth={STROKE_WIDTH}
      />
      {selected ? <Circle cx={CENTER} cy={CENTER} r={5} fill={color} /> : null}
    </Svg>
  );
}

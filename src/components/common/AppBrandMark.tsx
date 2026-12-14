import { useId } from 'react';
import Svg, { Defs, FeDropShadow, Filter, Path } from 'react-native-svg';

import { shadow, useThemeColors } from '@/theme';

type Props = {
  /** Mark edge length. Defaults to the 72px hero size used on the welcome
   * screen; the boot screen uses the same size so the two surfaces share one
   * mark. */
  size?: number;
  /** `muted` is reserved for the inactive wide-detail placeholder; `overlay`
   * places the mark over media; `artwork` follows the onboarding scenery. */
  tone?: 'accent' | 'muted' | 'overlay' | 'artwork';
};

const PSSTPSST_MARK_PATH =
  'M287.6606 708.1779 A300 300 0 1 1 409.394 790.9078 A30 30 0 0 0 382.8222 793.9203 A136 136 0 0 1 296.6284 815.2259 A24 24 0 0 1 286.0721 811.6766 A12 12 0 0 1 284.1484 792.8168 A61 61 0 0 0 287.6606 708.1779 Z M596.8528 424.1472 A120 120 0 0 1 596.8528 593.8528 A20 20 0 0 1 568.5685 565.5685 A80 80 0 0 0 568.5685 452.4315 A20 20 0 0 1 596.8528 424.1472 Z M667.5635 353.4365 A220 220 0 0 1 667.5635 664.5635 A20 20 0 0 1 639.2792 636.2792 A180 180 0 0 0 639.2792 381.7208 A20 20 0 0 1 667.5635 353.4365 Z';

/**
 * The PsstPsst brand mark: an accent speech bubble with two negative-space
 * sound waves, reused wherever the app introduces itself.
 * DESIGN §8.
 */
export function AppBrandMark({ size = 72, tone = 'accent' }: Props) {
  const c = useThemeColors();
  const shadowId = useId();
  const shadowScale = 1024 / size;
  const color =
    tone === 'artwork'
      ? c.brandArtworkForeground
      : tone === 'muted'
        ? c.textMuted
        : tone === 'overlay'
          ? c.onOverlay
          : c.accent;
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      {tone === 'artwork' ? (
        <Defs>
          <Filter id={shadowId} x="-50%" y="-50%" width="200%" height="200%">
            <FeDropShadow
              dx={0}
              dy={shadow.artworkMark.offset * shadowScale}
              stdDeviation={shadow.artworkMark.radius * shadowScale}
              floodColor={shadow.artworkMark.color}
              floodOpacity={shadow.artworkMark.opacity}
            />
          </Filter>
        </Defs>
      ) : null}
      <Path
        d={PSSTPSST_MARK_PATH}
        fill={color}
        fillRule="evenodd"
        filter={tone === 'artwork' ? `url(#${shadowId})` : undefined}
      />
    </Svg>
  );
}

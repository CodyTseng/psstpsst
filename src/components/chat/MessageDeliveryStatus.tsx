import Check from 'lucide-react-native/icons/check';
import { DangerCircle as CircleAlert } from '@solar-icons/react-native/category/ui/Linear/DangerCircle';
import { ClockCircle as Clock } from '@solar-icons/react-native/category/time/Linear/ClockCircle';
import { DangerTriangle as TriangleAlert } from '@solar-icons/react-native/category/ui/Linear/DangerTriangle';

import { type MessageDelivery } from '@/stores/delivery-status.store';
import { iconStrokeWidth } from '@/theme/icons';
import { useThemeColors } from '@/theme';

import { MESSAGE_DELIVERY_ICON_SIZE } from './bubble-layout';
export { MESSAGE_DELIVERY_ICON_SIZE } from './bubble-layout';

type Props = {
  delivery: MessageDelivery;
  /** Base color — matches the bubble's metadata text. Failures override to
   * danger. */
  color: string;
  /** Optional larger slot for controls outside compact bubble metadata. */
  size?: number;
};

/**
 * Inline delivery glyph next to the timestamp inside the bubble:
 *   signing / sending → a clock (pending)
 *   sent → a check
 *   partial → a warning triangle
 *   failed → a danger alert
 * Just the glyph — the surrounding metadata (time + this) is the tap target that
 * opens the per-relay sheet; the exact `n/m` lives there.
 */
export function MessageDeliveryStatus({
  delivery,
  color,
  size = MESSAGE_DELIVERY_ICON_SIZE,
}: Props) {
  const c = useThemeColors();

  let Icon = Clock;
  let iconColor = color;
  if (delivery.phase === 'sent') {
    Icon = Check;
  } else if (delivery.phase === 'partial') {
    Icon = TriangleAlert;
    iconColor = c.warning;
  } else if (delivery.phase === 'failed') {
    Icon = CircleAlert;
    iconColor = c.danger;
  }

  return (
    <Icon
      strokeWidth={delivery.phase === 'sent' ? iconStrokeWidth.compact : undefined}
      size={size}
      color={iconColor}
    />
  );
}

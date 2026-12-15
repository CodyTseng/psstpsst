import { useVerticalBarEdgeIOS } from 'expo-status-bar';
import { useWindowDimensions } from 'react-native';

import { hasRoomForTwoPanes, isWideLayoutSize } from '@/lib/layout/wide-layout';
import { IS_IPHONE } from '@/lib/platform';

/** Keep the stack, native tabs and page chrome on the same window geometry. */
export function useWindowLayout() {
  const { width, height } = useWindowDimensions();
  const edge = useVerticalBarEdgeIOS();
  const wide = isWideLayoutSize(width, height);
  return {
    width,
    height,
    wide,
    edge,
    wideRail: !!edge && wide,
    underRail: !!edge && !wide,
    observeCorner: IS_IPHONE && !edge && height > width && hasRoomForTwoPanes(width, height),
  };
}

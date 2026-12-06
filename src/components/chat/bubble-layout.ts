import { PixelRatio } from 'react-native';

/** Row geometry shared by stored and pending chat bubbles. */
export const BUBBLE_ROW_PADDING_HORIZONTAL = 16;
// Snap shared insets before layout so bubble copies and aligned content use
// the same physical pixels at fractional display densities.
export const BUBBLE_PADDING_VERTICAL = PixelRatio.roundToNearestPixel(6);
export const BUBBLE_PADDING_HORIZONTAL = PixelRatio.roundToNearestPixel(10);
export const BUBBLE_MAX_WIDTH = '85%' as const;
export const BUBBLE_GAP = 2;
export const BUBBLE_GROUP_GAP = 12;

export function messageBubbleTopGap(groupStart = false, separatorAbove = false) {
  return separatorAbove ? 0 : groupStart ? BUBBLE_GROUP_GAP : BUBBLE_GAP;
}
/** Space reserved for the selection checkbox beside received messages. */
export const BUBBLE_SELECTION_OFFSET = 32;

/** Compact delivery glyph shared by message metadata and appearance previews. */
export const MESSAGE_DELIVERY_ICON_SIZE = 11;
/** Optical spacing between the timestamp and delivery glyph. */
export const MESSAGE_META_GAP = 2;

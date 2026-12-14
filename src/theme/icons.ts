/** Shared view box sizes for glyphs from either icon family. */
export const iconSize = {
  compact: 16,
  inline: 18,
  control: 20,
  row: 22,
  standard: 24,
} as const;

/** Solar Linear uses a 1.5-unit outline in its 24-unit artwork. */
export const iconStrokeWidth = {
  default: 1.5,
  /** Keep tiny check and dismiss glyphs legible at metadata sizes. */
  compact: 2,
} as const;

/** Zoom in on sparse Lucide artwork while keeping the visible outline weight. */
export function insetIconViewBox(drawingSize: number) {
  const inset = (iconSize.standard - drawingSize) / 2;
  return {
    viewBox: `${inset} ${inset} ${drawingSize} ${drawingSize}`,
    strokeWidth: (iconStrokeWidth.default * drawingSize) / iconSize.standard,
  };
}

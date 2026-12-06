export type ChromeEdgeBlurProps = {
  edge: 'top' | 'bottom';
  height: number;
};

/** Backdrop passes are ordered from the widest and weakest to the strongest. */
export const chromeBlurLayers = [
  { extent: 1, radius: 4 },
  { extent: 0.78, radius: 10 },
  { extent: 0.52, radius: 18 },
] as const;

/** An eased mask keeps adjacent blur passes from ending in visible bands. */
export const softBlurMaskStops = [
  [0.12, 0.96], [0.25, 0.84], [0.38, 0.68], [0.50, 0.50],
  [0.62, 0.32], [0.75, 0.16], [0.88, 0.04],
] as const;

/** Carry the stronger passes through the title row before tapering off. */
export function chromeBlurExtent(edge: ChromeEdgeBlurProps['edge'], extent: number): number {
  return edge === 'top' ? (1 + extent) / 2 : extent;
}

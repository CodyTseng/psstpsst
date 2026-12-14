export type ChromeEdgeBlurProps = {
  edge: 'top' | 'bottom';
  height: number;
};

/** Mirror these evenly spaced stops in ProgressiveEdgeBlur.swift. */
export const blurMaskStops = [
  [0.1, 0.99],
  [0.2, 0.97],
  [0.3, 0.94],
  [0.4, 0.89],
  [0.5, 0.82],
  [0.6, 0.7],
  [0.7, 0.52],
  [0.8, 0.28],
  [0.9, 0.08],
] as const;

export type ChromeEdgeBlurProps = {
  edge: 'top' | 'bottom';
  height: number | '100%';
};

/** Mirror these evenly spaced stops in ProgressiveEdgeBlur.swift. */
export const blurMaskStops = [
  [0.10, 0.99], [0.20, 0.97], [0.30, 0.94], [0.40, 0.89], [0.50, 0.82],
  [0.60, 0.70], [0.70, 0.52], [0.80, 0.28], [0.90, 0.08],
] as const;

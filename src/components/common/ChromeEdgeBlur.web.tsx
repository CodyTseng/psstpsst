import { createElement, useEffect, useState } from 'react';

import { chromeBlurExtent, chromeBlurLayers, softBlurMaskStops, type ChromeEdgeBlurProps } from './chrome-edge-blur';

export function useChromeEdgeBlurAvailable() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!globalThis.CSS?.supports?.('backdrop-filter', 'blur(1px)')) return;
    const preference = window.matchMedia('(prefers-reduced-transparency: reduce)');
    const update = () => setEnabled(!preference.matches);
    update();
    preference.addEventListener('change', update);
    return () => preference.removeEventListener('change', update);
  }, []);
  return enabled;
}

const topMask = ['#000', ...softBlurMaskStops.map(([offset, opacity]) =>
  `rgba(0, 0, 0, ${opacity}) ${Math.round(offset * 100)}%`), 'transparent'].join(', ');

export function ChromeEdgeBlur({ edge }: ChromeEdgeBlurProps) {
  const inward = edge === 'top' ? 'bottom' : 'top';
  return chromeBlurLayers.map(({ extent, radius }) => createElement('div', {
    key: radius,
    'aria-hidden': true,
    style: {
      position: 'absolute',
      left: 0,
      right: 0,
      [edge]: 0,
      height: `${chromeBlurExtent(edge, extent) * 100}%`,
      pointerEvents: 'none',
      backdropFilter: `blur(${radius}px)`,
      maskImage: edge === 'top' ? `linear-gradient(to bottom, ${topMask})`
        : `linear-gradient(to ${inward}, #000, #000 24%, transparent)`,
    },
  }));
}

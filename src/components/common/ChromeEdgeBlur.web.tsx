import { createElement, useEffect, useState } from 'react';

import { blurMaskStops, type ChromeEdgeBlurProps } from './chrome-edge-blur';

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

function blurMask(direction: 'top' | 'bottom') {
  const colors = blurMaskStops.map(
    ([offset, opacity]) => `rgba(0, 0, 0, ${opacity}) ${Math.round(offset * 100)}%`,
  );
  return `linear-gradient(to ${direction}, #000, ${colors.join(', ')}, transparent)`;
}

const masks = {
  top: blurMask('bottom'),
  bottom: blurMask('top'),
};

export function ChromeEdgeBlur({ edge }: ChromeEdgeBlurProps) {
  return createElement('div', {
    'aria-hidden': true,
    style: {
      position: 'absolute',
      inset: 0,
      pointerEvents: 'none',
      backdropFilter: 'blur(3px)',
      maskImage: masks[edge],
    },
  });
}

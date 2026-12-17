import { createContext } from 'react';
import { spacing } from '@/theme/spacing';

// Each screen owns its header. The backdrop knows the actual extent of the
// live blur (including any extension) or its shorter accessibility fallback.
export const ReportHeaderFade = createContext<((height: number) => void) | null>(null);
export const HeaderFadeHeight = createContext(0);

export function indicatorInsets(header: number, footer = 0, translation = 0, inverted = false) {
  'worklet';
  const top = (header > 0 ? header + spacing.xs : 0) + translation;
  const bottom = footer > 0 ? footer + spacing.xs : 0;
  return { top: inverted ? bottom : top, bottom: inverted ? top : bottom, left: 0, right: 0 };
}

export function indicatorFrame(
  height: number,
  content: number,
  offset: number,
  top: number,
  bottom: number,
  inverted: boolean,
) {
  'worklet';
  const track = Math.max(0, height - top - bottom);
  if (content <= height || track <= 0) return { height: 0, translateY: 0 };
  const length = Math.min(track, Math.max(spacing.xl, (track * height) / content));
  const progress = Math.max(0, Math.min(1, offset / (content - height)));
  return {
    height: length,
    translateY: top + (track - length) * (inverted ? 1 - progress : progress),
  };
}

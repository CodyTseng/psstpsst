import { Easing, ReduceMotion } from 'react-native-reanimated';

/** Shared selection-capsule movement for tabs and segmented controls. */
export const tabSelectionTiming = {
  duration: 220,
  easing: Easing.inOut(Easing.cubic),
  reduceMotion: ReduceMotion.System,
} as const;

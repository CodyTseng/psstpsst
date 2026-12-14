import type { SharedValue } from 'react-native-reanimated';

/** Keyboard/panel displacement and the extra list padding for a growing input row. */
export type ComposerInsets = {
  live: SharedValue<number>;
  settled: SharedValue<number>;
  rowExtra?: SharedValue<number>;
  inline?: boolean;
};

/**
 * Runs non-urgent panel setup in the macrotask after the next animation frame.
 * The UI-thread panel transition gets a chance to paint before React mounts a
 * comparatively expensive body such as the custom-emoji grid.
 */
export function scheduleComposerPanelWorkAfterPaint(work: () => void): () => void {
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let pending = true;
  const frame = requestAnimationFrame(() => {
    timeout = setTimeout(() => {
      pending = false;
      work();
    }, 0);
  });

  return () => {
    if (!pending) return;
    cancelAnimationFrame(frame);
    if (timeout !== null) clearTimeout(timeout);
  };
}

/** Adjust for the composer's existing bottom padding as the keyboard moves. */
export function composerKeyboardOccupiedHeight(
  height: number,
  progress: number,
  offset: number,
): number {
  'worklet';
  const adjustment = offset * Math.min(1, Math.max(0, progress));
  return height > 0 ? Math.max(0, height + adjustment) : height;
}

export type ComposerKeyboardTransition = {
  completed: number;
  completedAt: number;
  targetOpen: boolean | null;
};

/** Reconcile Android's settled IME insets when an animation callback is missing. */
export function syncComposerKeyboardFallback(
  height: number,
  completed: number,
  eventTime: number,
  afterGracePeriod: boolean,
  currentHeight: SharedValue<number>,
  progress: SharedValue<number>,
  moving: SharedValue<boolean>,
  nativeTransition: SharedValue<ComposerKeyboardTransition>,
): void {
  'worklet';
  const native = nativeTransition.value;
  const opening = height > 0;
  if (native.completed !== completed) return;
  if (moving.value && native.targetOpen !== null && native.targetOpen !== opening) return;
  // The two final events can cross the native/JS boundary in either order.
  if (
    !moving.value &&
    native.completed > 0 &&
    eventTime - native.completedAt <= 100 &&
    currentHeight.value > 0 === opening
  )
    return;
  if (!afterGracePeriod && (moving.value || currentHeight.value > 0)) return;
  if (moving.value || Math.abs(currentHeight.value - height) > 1) {
    currentHeight.value = height;
    progress.value = opening ? 1 : 0;
    moving.value = false;
  }
}

/** Only use a fully open software keyboard to size the emoji picker. */
export function resolveComposerEmojiHeight(
  keyboardHeight: number,
  progress: number,
  restingInset: number,
  previousHeight: number,
): number {
  return progress >= 1 && keyboardHeight > restingInset ? keyboardHeight : previousHeight;
}

/** Directly interpolates the occupied slot from an open panel to the keyboard. */
export function interpolateComposerPanelToKeyboard(
  panelHeight: number,
  keyboardHeight: number,
  progress: number,
  safeHeight: number,
): number {
  'worklet';
  const clampedProgress = Math.min(1, Math.max(0, progress));
  return Math.max(safeHeight, panelHeight * (1 - clampedProgress) + keyboardHeight);
}

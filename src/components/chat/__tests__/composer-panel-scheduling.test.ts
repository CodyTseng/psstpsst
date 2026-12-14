import type { SharedValue } from 'react-native-reanimated';
import {
  composerKeyboardOccupiedHeight,
  type ComposerKeyboardTransition,
  interpolateComposerPanelToKeyboard,
  resolveComposerEmojiHeight,
  scheduleComposerPanelWorkAfterPaint,
  syncComposerKeyboardFallback,
} from '../composer-panel-scheduling';

describe('Android composer keyboard fallback', () => {
  function shared<T>(value: T): SharedValue<T> {
    return { value } as SharedValue<T>;
  }

  it('uses the settled inset when split-screen skips the animation', () => {
    const height = shared(0);
    const progress = shared(0);
    const moving = shared(false);
    const transition = shared<ComposerKeyboardTransition>({
      completed: 0,
      completedAt: 0,
      targetOpen: null,
    });
    syncComposerKeyboardFallback(314, 0, 500, false, height, progress, moving, transition);
    expect([height.value, progress.value]).toEqual([314, 1]);
    syncComposerKeyboardFallback(260, 0, 500, true, height, progress, moving, transition);
    expect(height.value).toBe(260);
  });

  it('recovers an interrupted opening and a closing without native events', () => {
    const height = shared(0);
    const progress = shared(0);
    const moving = shared(true);
    const transition = shared<ComposerKeyboardTransition>({
      completed: 1,
      completedAt: 0,
      targetOpen: true,
    });
    syncComposerKeyboardFallback(314, 1, 500, false, height, progress, moving, transition);
    expect([height.value, progress.value, moving.value]).toEqual([0, 0, true]);
    syncComposerKeyboardFallback(314, 1, 500, true, height, progress, moving, transition);
    expect([height.value, progress.value, moving.value]).toEqual([314, 1, false]);
    syncComposerKeyboardFallback(0, 1, 500, true, height, progress, moving, transition);
    expect([height.value, progress.value, moving.value]).toEqual([0, 0, false]);
  });

  it('leaves a completed native animation in charge of the final position', () => {
    const height = shared(150);
    const progress = shared(0.5);
    const moving = shared(true);
    const transition = shared<ComposerKeyboardTransition>({
      completed: 0,
      completedAt: 0,
      targetOpen: null,
    });
    syncComposerKeyboardFallback(314, 0, 500, false, height, progress, moving, transition);
    expect([height.value, progress.value]).toEqual([150, 0.5]);
    moving.value = false;
    height.value = 320;
    progress.value = 1;
    transition.value = { completed: 1, completedAt: 510, targetOpen: null };
    syncComposerKeyboardFallback(314, 0, 500, true, height, progress, moving, transition);
    expect([height.value, progress.value]).toEqual([320, 1]);
  });

  it('ignores a pending hide after the next native opening starts', () => {
    const height = shared(90);
    const progress = shared(0.3);
    const moving = shared(true);
    const transition = shared<ComposerKeyboardTransition>({
      completed: 0,
      completedAt: 0,
      targetOpen: true,
    });
    syncComposerKeyboardFallback(0, 0, 500, true, height, progress, moving, transition);
    expect([height.value, progress.value, moving.value]).toEqual([90, 0.3, true]);
  });

  it('keeps the native height when the same-direction RN final event arrives just after completion', () => {
    const height = shared(320);
    const progress = shared(1);
    const moving = shared(false);
    const transition = shared<ComposerKeyboardTransition>({
      completed: 1,
      completedAt: 480,
      targetOpen: null,
    });
    syncComposerKeyboardFallback(314, 1, 500, true, height, progress, moving, transition);
    expect(height.value).toBe(320);
  });
});

describe('composer panel scheduling', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('runs heavy setup in a macrotask after the next animation frame', () => {
    jest.useFakeTimers();
    const work = jest.fn();
    const frames: FrameRequestCallback[] = [];
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return 21;
    });

    scheduleComposerPanelWorkAfterPaint(work);

    expect(work).not.toHaveBeenCalled();
    frames[0]?.(0);
    expect(work).not.toHaveBeenCalled();
    jest.runOnlyPendingTimers();
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('cancels setup before either scheduling stage completes', () => {
    jest.useFakeTimers();
    const work = jest.fn();
    const frames: FrameRequestCallback[] = [];
    const cancelFrame = jest.spyOn(global, 'cancelAnimationFrame').mockImplementation(() => {});
    jest.spyOn(global, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      return 22;
    });

    const cancelBeforeFrame = scheduleComposerPanelWorkAfterPaint(work);
    cancelBeforeFrame();
    expect(cancelFrame).toHaveBeenCalledWith(22);

    const cancelAfterFrame = scheduleComposerPanelWorkAfterPaint(work);
    frames[1]?.(0);
    cancelAfterFrame();
    jest.runOnlyPendingTimers();
    expect(work).not.toHaveBeenCalled();
  });

  it('moves directly from the panel height to a taller keyboard without dipping', () => {
    const heights = [
      interpolateComposerPanelToKeyboard(150, 0, 0, 34),
      interpolateComposerPanelToKeyboard(150, 75, 0.25, 34),
      interpolateComposerPanelToKeyboard(150, 150, 0.5, 34),
      interpolateComposerPanelToKeyboard(150, 300, 1, 34),
    ];

    expect(heights).toEqual([150, 187.5, 225, 300]);
  });

  it('adds the keyboard gap as the software keyboard opens', () => {
    expect(composerKeyboardOccupiedHeight(0, 1, 8)).toBe(0);
    expect(composerKeyboardOccupiedHeight(150, 0.5, 8)).toBe(154);
    expect(composerKeyboardOccupiedHeight(300, 1, 8)).toBe(308);
    expect(composerKeyboardOccupiedHeight(300, 1, 0)).toBe(300);
  });

  it('finishes the panel handoff at the same height as the keyboard with its gap', () => {
    const opened = composerKeyboardOccupiedHeight(300, 1, 8);
    const halfway = composerKeyboardOccupiedHeight(150, 0.5, 8);
    expect(interpolateComposerPanelToKeyboard(150, 0, 0, 28)).toBe(150);
    expect(interpolateComposerPanelToKeyboard(150, halfway, 0.5, 28)).toBe(229);
    expect(interpolateComposerPanelToKeyboard(150, opened, 1, 28)).toBe(opened);
  });

  it('reduces Android’s existing 12-unit composer padding to eight above the software keyboard', () => {
    expect(composerKeyboardOccupiedHeight(0, 1, -4)).toBe(0);
    expect(composerKeyboardOccupiedHeight(150, 0.5, -4)).toBe(148);
    expect(composerKeyboardOccupiedHeight(300, 1, -4) + 12 - 300).toBe(8);
  });

  it.each([8, -4])(
    'keeps the composer still when the emoji picker matches the keyboard offset %s',
    (gap) => {
      const keyboardHeight = 300;
      const pickerHeight = composerKeyboardOccupiedHeight(keyboardHeight, 1, gap);
      for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
        const keyboardSlot = composerKeyboardOccupiedHeight(
          keyboardHeight * progress,
          progress,
          gap,
        );
        expect(Math.max(pickerHeight, keyboardSlot)).toBe(pickerHeight);
        expect(interpolateComposerPanelToKeyboard(pickerHeight, keyboardSlot, progress, 28)).toBe(
          pickerHeight,
        );
      }
    },
  );

  it('does not remember a partially open or hardware keyboard as the picker height', () => {
    const partialHeight = composerKeyboardOccupiedHeight(45, 0.15, 8);
    const opened = resolveComposerEmojiHeight(partialHeight, 0.15, 28, 340);
    expect(opened).toBe(340);
    expect(resolveComposerEmojiHeight(0, 0, 28, opened)).toBe(340);
    expect(resolveComposerEmojiHeight(0, 1, 28, 308)).toBe(308);
    expect(resolveComposerEmojiHeight(308, 1, 28, opened)).toBe(308);
  });

  it('moves directly to a shorter keyboard without rebounding', () => {
    const heights = [
      interpolateComposerPanelToKeyboard(150, 0, 0, 34),
      interpolateComposerPanelToKeyboard(150, 25, 0.25, 34),
      interpolateComposerPanelToKeyboard(150, 50, 0.5, 34),
      interpolateComposerPanelToKeyboard(150, 100, 1, 34),
    ];

    expect(heights).toEqual([150, 137.5, 125, 100]);
  });
});

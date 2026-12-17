import { indicatorFrame, indicatorInsets } from '../scroll-indicator';

describe('vertical scroll indicators', () => {
  it('keeps the native indicator beyond the fade without reserving an unused edge', () => {
    expect(indicatorInsets(116)).toEqual({ top: 120, bottom: 0, left: 0, right: 0 });
    expect(indicatorInsets(0).top).toBe(0);
  });

  it('maps the translated timeline and expanded input to opposite native edges', () => {
    expect(indicatorInsets(116, 80 + 40, 300, true)).toMatchObject({ top: 124, bottom: 420 });
    expect(indicatorInsets(0, 80, 300, true)).toMatchObject({ top: 84, bottom: 300 });
  });

  it.each([false, true])('keeps both ends visible on Android (inverted=%s)', (inverted) => {
    const start = indicatorFrame(800, 3200, -10, 420, 124, inverted);
    const end = indicatorFrame(800, 3200, 2500, 420, 124, inverted);
    expect((inverted ? end : start).translateY).toBe(420);
    expect((inverted ? start : end).translateY + start.height).toBe(800 - 124);
    expect(indicatorFrame(800, 3200, 1200, 420, 124, inverted).translateY).toBe(516);
  });

  it('clamps the minimum thumb and hides it when there is no track or overflow', () => {
    expect(indicatorFrame(200, 5000, 0, 100, 90, false).height).toBe(10);
    expect(indicatorFrame(200, 5000, 0, 120, 90, true).height).toBe(0);
    expect(indicatorFrame(200, 200, 0, 100, 0, false).height).toBe(0);
  });
});

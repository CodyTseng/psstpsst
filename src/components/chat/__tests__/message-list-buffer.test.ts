type Range = { first: number; last: number };

// Exercise the patched window calculation used by FlatList, including its stock fallback.
const { computeWindowedRenderLimits } = jest.requireActual(
  '@react-native/virtualized-lists/Lists/VirtualizeUtils',
);

function limits(
  previous: Range,
  offset: number,
  { count = 300, velocity = 0, tolerance = 0.4, measured = true, height = 1000 } = {},
): Range {
  const cell = (index: number) => ({ offset: index * 100, length: 100, isMounted: measured });
  return computeWindowedRenderLimits(
    { data: null, getItemCount: () => count },
    20,
    21,
    previous,
    { getCellMetricsApprox: cell, getCellMetrics: measured ? cell : () => null },
    { offset, velocity, visibleLength: height, zoomScale: 1 },
    tolerance,
  );
}

describe('Android message list overscan', () => {
  const previous = { first: 20, last: 230 };

  it('keeps both measured edges stable on small reversals without changing the window size', () => {
    expect(limits(previous, 12125, { tolerance: 0 })).toEqual({ first: 21, last: 231 });
    for (const offset of [12125, 11940, 12400, 11600]) {
      expect(limits(previous, offset)).toEqual(previous);
    }
  });

  it('uses the stock window for sustained scrolling, flings, jumps, resize and missing frames', () => {
    for (const [offset, options] of [
      [12600, {}],
      [11599, {}],
      [12125, { velocity: 3 }],
      [11940, { velocity: -3 }],
      [24500, {}],
      [12125, { height: 650 }],
      [12125, { measured: false }],
      [12125, { count: 200 }],
    ] as const) {
      const expected = limits(previous, offset, { ...options, tolerance: 0 });
      expect(expected).not.toEqual(previous);
      expect(limits(previous, offset, options)).toEqual(expected);
    }
  });

  it('restores the newest edge before the final scroll event checks onStartReached', () => {
    // A short first row fits inside the tolerance even when overscan begins at zero.
    let range = { first: 1, last: 111 };
    for (let offset = 10160; offset >= 160; offset -= 100) {
      range = limits(range, offset, { count: 112 });
    }
    // The inverted list must already include row zero before the final jump to zero.
    expect(range.first).toBe(0);
  });

  it('includes the oldest edge when the last row fits inside the tolerance', () => {
    const nearEnd = { first: 89, last: 298 };
    expect(limits(nearEnd, 18950).last).toBe(299);
  });

  it('continues filling after pagination and covers the last visible message', () => {
    const old = { first: 0, last: 99 };
    expect(limits(old, 2500, { count: 120 })).toEqual({ first: 0, last: 119 });
    expect(limits(old, 11000, { count: 120 }).last).toBe(119);
  });
});

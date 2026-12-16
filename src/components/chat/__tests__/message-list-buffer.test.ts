type Range = { first: number; last: number };

// Exercise the patched window calculation used by FlatList, including its stock fallback.
const { computeWindowedRenderLimits } = jest.requireActual(
  '@react-native/virtualized-lists/Lists/VirtualizeUtils',
);

function limits(
  previous: Range,
  offset: number,
  { count = 300, velocity = 0, tolerance = 0.4, measured = true, height = 1000, row = 100 } = {},
): Range {
  const cell = (index: number) => ({ offset: index * row, length: row, isMounted: measured });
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
      [17600, {}],
      [6500, {}],
      [12125, { velocity: 5 }],
      [11940, { velocity: -5 }],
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

  it('keeps a measured reserve on slow drags but refills on acceleration and near the edges', () => {
    const mounted = { first: 120, last: 330 };
    for (const direction of [-1, 1]) {
      const velocity = direction * 2;
      const near = 22000 + direction * 4500;
      const far = 22000 + direction * 5500;
      expect(limits(mounted, near, { count: 500, velocity })).toEqual(mounted);
      expect(limits(mounted, near, { count: 500, velocity: 0 })).toEqual(mounted);
      expect(limits(mounted, near, { count: 500, velocity: velocity * 2 })).toEqual(mounted);
      expect(limits(mounted, near, { count: 500, velocity: velocity * 3 })).not.toEqual(mounted);
      expect(limits(mounted, far, { count: 500, velocity })).not.toEqual(mounted);
    }
    expect(limits(previous, 9000, { velocity: -2 }).first).toBe(0);
    expect(limits(previous, 18000, { velocity: 2 }).last).toBeGreaterThan(230);
  });

  it('finishes filling a partial window instead of holding it across a stop', () => {
    const partial = { first: 48, last: 201 };
    expect(limits(partial, 12000).first).toBeLessThan(48);
    expect(limits(partial, 12000).last).toBeGreaterThan(201);
  });

  it.each([19, 119, 129, 229])(
    'keeps the window when a boundary falls in a gap before row %i',
    (row) => {
      const cell = (index: number) => ({
        offset: index * 100 + (index >= row ? 9 : 0),
        length: 100,
        isMounted: index >= 20 && index <= 230,
      });
      // Each of the four lookup offsets can fall into a gap between measured frames.
      expect(
        computeWindowedRenderLimits(
          { data: null, getItemCount: () => 300 },
          20,
          21,
          previous,
          { getCellMetricsApprox: cell, getCellMetrics: cell },
          { offset: 11905, velocity: 0.1, visibleLength: 1000, zoomScale: 1 },
          0.4,
        ),
      ).toEqual(previous);
    },
  );

  it('reserves the last batch for a reachable edge before the final scroll event', () => {
    // The next event can land at the endpoint before RN commits another batch.
    const options = { height: 400, row: 60, velocity: -8 };
    let range = limits({ first: 41, last: 181 }, 2400, options);
    expect(range.first).toBe(21);
    range = limits(range, 510, options);
    expect(range.first).toBe(0);
    const reverse = limits({ first: 186, last: 278 }, 17090, { ...options, velocity: 8 });
    expect(reverse.last).toBe(299);
  });

  it('retains mounted rows inside the buffer when a fling crosses either edge', () => {
    const mounted = { first: 110, last: 207 };
    const newer = limits(mounted, 9050, { velocity: -8 });
    const older = limits(mounted, 21750, { velocity: 8 });
    expect(newer).toEqual({ first: 90, last: 200 });
    expect(older).toEqual({ first: 117, last: 227 });
    for (const [offset, velocity] of [
      [6050, -8],
      [24150, 8],
    ]) {
      expect(limits(mounted, offset, { velocity })).toEqual(
        limits(mounted, offset, { velocity, tolerance: 0 }),
      );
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

  it('checks the newest edge once if row zero mounts after the final scroll event', () => {
    const { default: VirtualizedList } = jest.requireActual(
      '@react-native/virtualized-lists/Lists/VirtualizedList',
    );
    const onStartReached = jest.fn();
    const props = {
      data: Array.from({ length: 400 }, (_, index) => ({ key: String(index) })),
      getItemCount: (data: unknown[]) => data.length,
      getItem: (data: unknown[], index: number) => data[index],
      windowShiftThreshold: 0.4,
      onStartReached,
      onStartReachedThreshold: 1,
    };
    const list = new VirtualizedList(props);
    list._scheduleCellsToRenderUpdate = jest.fn();
    list._listMetrics.notifyListContentLayout({
      orientation: { horizontal: false, rtl: false },
      layout: { width: 400, height: 16000 },
    });
    list._scrollMetrics = { ...list._scrollMetrics, visibleLength: 600, offset: 0 };
    const current = list.state;
    list.state = { ...current, cellsAroundViewport: { first: 14, last: 221 } };
    list._maybeCallOnEdgeReached();
    expect(onStartReached).not.toHaveBeenCalled();

    // A metadata update can replace the array in the same commit.
    const previous = list.state;
    list.state = current;
    list.componentDidUpdate({ ...props, data: [...props.data] }, previous);
    expect(onStartReached).toHaveBeenCalledTimes(1);
    list._maybeCallOnEdgeReached();
    expect(onStartReached).toHaveBeenCalledTimes(1);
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

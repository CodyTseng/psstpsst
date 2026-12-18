import {
  mediaGridCellSize,
  mediaGridColumnCount,
  mediaGridMonthAtTop,
  mediaGridOffsets,
} from '../media-grid-layout';

describe('media grid layout', () => {
  it('keeps the title month visible across a divider in both scroll directions', () => {
    const data = [
      { type: 'row', monthLabel: 'May' },
      { type: 'month', monthLabel: 'May' },
      { type: 'row', monthLabel: 'April' },
      { type: 'month', monthLabel: 'April' },
    ] as const;
    const offsets = mediaGridOffsets(data, 128, 34);
    expect(offsets).toEqual([0, 128, 162, 290, 324]);
    const label = (top: number) => mediaGridMonthAtTop(data, offsets, top);
    const positions = [128, 132, 153, 154, 161.5, 162, 162.5, 170];
    const months = ['May', 'May', 'May', 'May', 'May', 'May', 'April', 'April'];
    expect(positions.map(label)).toEqual(months);
    expect(positions.reverse().map(label)).toEqual(months.reverse());
    expect(label(-10)).toBe('May');
    expect(label(0)).toBe('May');
    expect(label(600)).toBe('April');
    expect(mediaGridMonthAtTop([], [0], 100)).toBeNull();
  });

  it('uses the measured divider height across multiple large-text months', () => {
    const data = ['Dec', 'Nov', 'Oct', 'Sep', 'Aug', 'Jul', 'Jun', 'May'].flatMap(
      (monthLabel) =>
        [
          { type: 'row', monthLabel },
          { type: 'month', monthLabel },
        ] as const,
    );
    const offsets = mediaGridOffsets(data, 131, 43);
    expect(offsets[10]).toBe(870);
    expect(mediaGridMonthAtTop(data, offsets, 995)).toBe('Jul');
    expect(mediaGridMonthAtTop(data, offsets, 1035)).toBe('Jul');
    expect(mediaGridMonthAtTop(data, offsets, 1036)).toBe('Jul');
    expect(mediaGridMonthAtTop(data, offsets, 1044)).toBe('Jul');
    expect(mediaGridMonthAtTop(data, offsets, 1045)).toBe('Jun');
  });

  it('keeps three columns on compact widths', () => {
    expect(mediaGridColumnCount(390, 3, 144, 4)).toBe(3);
    expect(mediaGridCellSize(390, 3, 4)).toBe(127);
  });

  it('adds columns as the available content width grows', () => {
    expect(mediaGridColumnCount(600, 3, 144, 4)).toBe(4);
    expect(mediaGridColumnCount(900, 3, 144, 4)).toBe(6);
  });

  it('uses the compact desktop cell target independently of width', () => {
    expect(mediaGridColumnCount(900, 3, 128, 4)).toBe(6);
    expect(mediaGridColumnCount(1_200, 3, 128, 4)).toBe(9);
  });
});

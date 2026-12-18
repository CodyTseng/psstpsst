/** Keep gallery cells near the runtime density target as the content pane resizes. */
export function mediaGridColumnCount(
  width: number,
  minColumns: number,
  minCellSize: number,
  gap: number,
): number {
  if (!Number.isFinite(width) || width <= 0) return minColumns;
  return Math.max(minColumns, Math.floor((width + gap) / (minCellSize + gap)));
}

export function mediaGridCellSize(width: number, columns: number, gap: number): number {
  if (!Number.isFinite(width) || width <= 0) return 0;
  return Math.max(1, Math.floor((width - gap * (columns - 1)) / columns));
}

type GridItem = { type: 'row' | 'month'; monthLabel: string };

/** Include the final edge so every cell has two bounds, even the oldest divider. */
export function mediaGridOffsets(
  data: readonly GridItem[],
  rowHeight: number,
  monthHeight: number,
) {
  const offsets = [0];
  for (const item of data) {
    offsets.push(offsets[offsets.length - 1] + (item.type === 'month' ? monthHeight : rowHeight));
  }
  return offsets;
}

/** A divider belongs to its month. Keep the title two lines tall through
 * the entire divider and clamp overscroll to the nearest month. */
export function mediaGridMonthAtTop(
  data: readonly GridItem[],
  offsets: readonly number[],
  top: number,
): string | null {
  let low = 0;
  let high = data.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (offsets[mid] < top) low = mid + 1;
    else high = mid;
  }
  return data[Math.max(0, low - 1)]?.monthLabel ?? null;
}

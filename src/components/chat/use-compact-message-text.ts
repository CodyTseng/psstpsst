import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, Platform, type TextLayoutEvent, type View } from 'react-native';

const MEASUREMENT_TIMEOUT_MS = 150;

// Reuse verified native layouts across chat opens and virtualized row remounts.
// Weak keys follow the presentation cache without retaining evicted messages.
type TextLayout = {
  spacer: string;
  limit: number;
  scale: number;
  fontScale: number;
  width: number | undefined;
  lines: number;
};
const layouts = new WeakMap<object, TextLayout>();

/** Fit a wrapped plain-text bubble to its longest line, including the timestamp. */
export function useCompactMessageText(
  text: string | undefined,
  spacer: string,
  limit: number | undefined,
  presentation?: object,
) {
  const ref = useRef<View>(null);
  const layoutKey = useMemo(() => ({ text, spacer, limit }), [text, spacer, limit]);
  // The pane width can arrive after the first render. Look up the snapshot
  // when its constraints become known, before requesting another text layout.
  const cachedLayout = useMemo(() => {
    if (!presentation || !text || !limit) return;
    const cached = layouts.get(presentation);
    if (
      cached &&
      cached.limit === limit &&
      cached.spacer === spacer &&
      cached.fontScale === PixelRatio.getFontScale() &&
      cached.scale === PixelRatio.get()
    ) {
      return {
        key: layoutKey,
        width: cached.width,
        lines: cached.lines,
        ready: true,
        revealed: true,
      };
    }
  }, [layoutKey, limit, presentation, spacer, text]);
  const [measured, setMeasurement] = useState<
    | {
        key: typeof layoutKey | null;
        width: number | undefined;
        lines: number;
        ready: boolean;
        revealed: boolean;
      }
    | undefined
  >(cachedLayout);
  const measurement = measured ?? cachedLayout;
  if (!measured && cachedLayout) setMeasurement(cachedLayout);
  const current = measurement?.key === layoutKey ? measurement : undefined;
  const eligible = !!text && !!spacer && (limit === undefined || limit > 0);
  const pending = eligible && !measurement?.revealed;
  const canMeasure =
    eligible && limit !== undefined && measurement?.key !== null && !current?.ready;

  useEffect(() => {
    if (!presentation || !current?.ready || !limit || current.lines <= 0) return;
    layouts.set(presentation, {
      spacer,
      limit,
      scale: PixelRatio.get(),
      fontScale: PixelRatio.getFontScale(),
      width: current.width,
      lines: current.lines,
    });
  }, [current, limit, presentation, spacer]);

  const measure = useCallback(
    (width: number, lines: number, measuredAtWidth: number | undefined) => {
      setMeasurement((previous) => {
        if (previous?.key === null) return previous;
        const attempt = previous?.key === layoutKey ? previous : undefined;
        if (attempt?.ready || attempt?.width !== measuredAtWidth) return previous;
        const valid = Number.isFinite(width) && width > 0;
        if (attempt?.width !== undefined) {
          const fits = valid && lines <= attempt.lines && width <= attempt.width + 1;
          return {
            ...attempt,
            width: fits ? attempt.width : undefined,
            ready: true,
            revealed: true,
          };
        }
        // Leave a layout unit for differences between line metrics and Yoga rounding.
        const rounded = Math.ceil(width) + 1;
        if (valid && lines > 1 && limit !== undefined && rounded + 1 < limit) {
          return {
            key: layoutKey,
            width: rounded,
            lines,
            ready: false,
            revealed: previous?.revealed ?? false,
          };
        }
        return { key: layoutKey, width: undefined, lines, ready: true, revealed: true };
      });
    },
    [layoutKey, limit],
  );

  useEffect(() => {
    if (!pending) return;
    // Count viewport and text measurement against the same first-display budget.
    // A late viewport must not retighten a bubble already shown at natural width.
    const timeout = setTimeout(
      () =>
        setMeasurement((previous) => {
          if (previous?.revealed) return previous;
          // If only the tighter width timed out, the natural layout was
          // measured successfully. Reuse that fallback on the next open.
          return {
            key: previous?.key ?? null,
            width: undefined,
            lines: previous?.lines ?? 0,
            ready: true,
            revealed: true,
          };
        }),
      MEASUREMENT_TIMEOUT_MS,
    );
    return () => clearTimeout(timeout);
  }, [pending]);

  useEffect(() => {
    if (pending || !canMeasure) return;
    // After a resize, drop an unverified candidate without hiding the bubble.
    const timeout = setTimeout(
      () =>
        setMeasurement((previous) =>
          previous?.key === layoutKey && previous.ready
            ? previous
            : { key: layoutKey, width: undefined, lines: 0, ready: true, revealed: true },
        ),
      MEASUREMENT_TIMEOUT_MS,
    );
    return () => clearTimeout(timeout);
  }, [canMeasure, layoutKey, pending]);

  const onTextLayout = useCallback(
    ({ nativeEvent: { lines } }: TextLayoutEvent) => {
      measure(Math.max(...lines.map((line) => line.width)), lines.length, current?.width);
    },
    [current?.width, measure],
  );

  useLayoutEffect(() => {
    if (!canMeasure || Platform.OS !== 'web') return;
    const wrapper = ref.current as unknown as HTMLElement | null;
    const paragraph = wrapper?.firstElementChild;
    const body = paragraph?.firstChild;
    const meta = paragraph?.lastElementChild?.textContent;
    const metaNode = paragraph?.lastElementChild?.firstChild;
    if (!body || body.nodeType !== 3 || !meta || !metaNode || metaNode.nodeType !== 3) {
      measure(0, 0, current?.width);
      return;
    }

    const range = paragraph.ownerDocument.createRange();
    range.selectNodeContents(body);
    // Bidirectional text can produce several rectangles on the same line.
    const bodyLines = new Map<number, { left: number; right: number }>();
    let lastBodyRect: DOMRect | undefined;
    for (const rect of range.getClientRects()) {
      if (rect.width <= 0) continue;
      const line = bodyLines.get(rect.top);
      if (line) {
        line.left = Math.min(line.left, rect.left);
        line.right = Math.max(line.right, rect.right);
      } else {
        bodyLines.set(rect.top, { left: rect.left, right: rect.right });
      }
      if (!lastBodyRect || rect.top > lastBodyRect.top) lastBodyRect = rect;
    }
    const metaStart = meta.indexOf('\u2007');
    if (!lastBodyRect || metaStart < 0) {
      measure(0, 0, current?.width);
      return;
    }
    // The zero-width break can be on the preceding line. Measure only the
    // nonbreaking spacer after it.
    range.setStart(metaNode, metaStart);
    range.setEnd(metaNode, meta.length);
    const metaLine = range.getBoundingClientRect();
    const separateMetaLine = metaLine.top >= lastBodyRect.top + lastBodyRect.height / 2;
    const lineCount = bodyLines.size + Number(separateMetaLine);
    if (!separateMetaLine) {
      const lastBodyLine = bodyLines.get(lastBodyRect.top)!;
      lastBodyLine.left = Math.min(lastBodyLine.left, metaLine.left);
      lastBodyLine.right = Math.max(lastBodyLine.right, metaLine.right);
    }
    const widestLine = Math.max(
      metaLine.width,
      ...Array.from(bodyLines.values(), (line) => line.right - line.left),
    );
    measure(widestLine, lineCount, current?.width);
  }, [canMeasure, current?.width, measure]);

  const native = Platform.OS !== 'web';
  return {
    pending,
    width: current?.width,
    ref: canMeasure && !native ? ref : undefined,
    onTextLayout: canMeasure && native ? onTextLayout : undefined,
    // Fabric deduplicates identical line metrics. A new text node guarantees
    // a report for the candidate, even when the wrapped lines are unchanged.
    textKey:
      native && eligible && measurement?.key !== null
        ? `${limit}:${current?.width ?? 'natural'}`
        : undefined,
  };
}

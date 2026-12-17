import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { PixelRatio, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { useWindowLayout } from '@/hooks/use-window-layout';
import { IS_MOBILE } from '@/lib/platform';
import {
  ImageVisibilityStoreContext,
  type ImageVisibilityStore,
} from '@/components/common/VisibilityAwareImage';

import { ATTACHMENT_FAILURE_TARGET_SIZE } from './attachment-layout';
import { BUBBLE_MAX_WIDTH } from './bubble-layout';

export type MessageCellFrame = { y: number; height: number };
type CellFrameReporter = (key: string, frame: MessageCellFrame | null) => void;
export const MessageCellFrameContext = createContext<{
  report: CellFrameReporter;
  timedOnly: boolean;
} | null>(null);

const MessageViewportWidth = createContext<number | undefined>(undefined);
const BUBBLE_WIDTH_FRACTION = parseFloat(BUBBLE_MAX_WIDTH) / 100;

export type MessageBodyLayout = {
  quoteMaxWidth: number;
  attachmentMaxWidth: number;
};

/** Quote and attachment constraints have the same row basis but separate action budgets. */
export function messageBodyLayout(
  rowWidth: number,
  attachmentActionWidth = ATTACHMENT_FAILURE_TARGET_SIZE,
  quoteActionWidth = 0,
): MessageBodyLayout {
  return {
    quoteMaxWidth: Math.max(
      0,
      Math.min(rowWidth * BUBBLE_WIDTH_FRACTION, rowWidth - quoteActionWidth),
    ),
    attachmentMaxWidth: Math.max(0, rowWidth - attachmentActionWidth),
  };
}

// Android window and layout callbacks can represent the same physical
// width with different floating-point precision. Use one cache key for both.
function paneWidth(width: number) {
  return IS_MOBILE ? PixelRatio.roundToNearestPixel(width) : width;
}

/** Measure the conversation pane once, rather than measuring every virtualized row. */
export function MessageLayoutViewport({
  children,
  imageVisibility = null,
  onCellFrame = null,
  timedCellFramesOnly = false,
}: {
  children: ReactNode;
  imageVisibility?: ImageVisibilityStore | null;
  onCellFrame?: CellFrameReporter | null;
  timedCellFramesOnly?: boolean;
}) {
  // A single native pane fills the safe area. Start with its known width so
  // opening a conversation can use verified bubble layouts on the first render.
  // Split panes and system rails need the actual container measurement.
  const window = useWindowLayout();
  const insets = useContext(SafeAreaInsetsContext);
  const [width, setWidth] = useState(() =>
    IS_MOBILE && !window.wide && !window.edge && insets
      ? paneWidth(Math.max(0, window.width - insets.left - insets.right))
      : 0,
  );
  const frameReporter = useMemo(
    () =>
      onCellFrame
        ? {
            report: onCellFrame,
            timedOnly: timedCellFramesOnly,
          }
        : null,
    [onCellFrame, timedCellFramesOnly],
  );
  return (
    <View
      style={{ flex: 1 }}
      onLayout={(event) => setWidth(paneWidth(event.nativeEvent.layout.width))}
    >
      <MessageViewportWidth.Provider value={width}>
        <MessageCellFrameContext value={frameReporter}>
          <ImageVisibilityStoreContext value={imageVisibility}>
            {children}
          </ImageVisibilityStoreContext>
        </MessageCellFrameContext>
      </MessageViewportWidth.Provider>
    </View>
  );
}

/** Standalone share previews measure locally; list rows reuse their pane's measurement. */
export function useMessageRowWidth(horizontalInset: number) {
  const viewportWidth = useContext(MessageViewportWidth);
  const [localWidth, setLocalWidth] = useState(0);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setLocalWidth(event.nativeEvent.layout.width);
  }, []);
  const width = viewportWidth ?? localWidth;
  return {
    width: width > 0 ? Math.max(0, width - horizontalInset) : undefined,
    onLayout: viewportWidth === undefined ? onLayout : undefined,
  };
}

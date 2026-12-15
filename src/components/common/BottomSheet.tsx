import { type ReactNode, type RefObject, useCallback, useState } from 'react';
import type { FlatList, FlatListProps, StyleProp, TextInput, ViewStyle } from 'react-native';

import { BottomSheetSurface } from './BottomSheetSurface';

export type BottomSheetProps<ItemT = never> = {
  visible: boolean;
  onClose: () => void;
  /** Allow interactive dismissal by backdrop or swipe. Default true. */
  dismissOnBackdropPress?: boolean;
  /** Input to focus after the native Modal becomes keyboard-ready. */
  inputFocusRef?: RefObject<TextInput | null>;
  /** Refocus `inputFocusRef` when an already-open sheet enters a new input step. */
  inputFocusKey?: string | number | null;
  /** Runs after the entrance animation completes. */
  onOpened?: () => void;
  /** Fired once the exit animation finishes and the sheet has unmounted. Use
   * this to launch another modal (e.g. the image picker) so two native modals
   * don't fight during the transition. */
  onClosed?: () => void;
  /** Show the drag grabber handle. Default true. */
  showHandle?: boolean;
  /** Width cap in two-pane layouts. Single-pane sheets always fill the window. */
  maxWidth?: number;
  /** Reports the actual usable width, including after a system resize. */
  onSheetWidthChange?: (width: number) => void;
  /** Fixed viewport height for a picker. Capped to the available sheet height. */
  cardHeight?: number;
  /** Task/detail title. When present, BottomSheet renders the standard fixed
   * close/title/action header below the grabber. Omit only for a short,
   * self-explanatory action sheet. */
  title?: string;
  /** Show a back button in the header when a step can return inside the sheet. */
  onHeaderBack?: () => void;
  /** One optional title-bar action or passive account identity indicator. */
  headerAction?: ReactNode;
  /** Optional non-scrolling business content below the standard header. It
   * receives the same ungated pull-to-dismiss gesture as the grabber. */
  fixedSubheader?: ReactNode;
  fixedSubheaderStyle?: StyleProp<ViewStyle>;
  /** Optional non-scrolling content below the body. BottomSheet owns its
   * horizontal padding and bottom safe-area inset. */
  fixedFooter?: ReactNode;
  /** Merged onto the body ScrollView viewport. Use this to give a bounded
   * scrolling preview a fixed height. */
  scrollStyle?: StyleProp<ViewStyle>;
  /** Fixed decoration painted above the body ScrollView, such as EdgeFade. */
  scrollOverlay?: ReactNode;
  /** Native inset shared by the floating control and the last scrollable row. */
  onScrollOverlayInsetChange?: (bottom: number) => void;
  /** Reset the shared body offset when one mounted sheet replaces its body with
   * another step (for example recipient picker -> confirmation preview). */
  scrollResetKey?: string | number;
  /** Full-screen content presented above the sheet, including on compact iPad sheets.
   * Use for an immersive child surface that must close back to this sheet. */
  modalOverlay?: ReactNode;
  /** Merged onto the scrollable content container. Body blocks default to
   * spacing.lg; list rows retain their own spacing. Do not add header clearance. */
  contentStyle?: StyleProp<ViewStyle>;
  /** Fills the body viewport when its content owns its own scrolling. */
  fixedBody?: ReactNode;
  /** Let a static fixed body dismiss the sheet from anywhere in its viewport. */
  fixedBodyDragToDismiss?: boolean;
  /** Make the sheet pull-down gesture available to a fixed body's own list. */
  fixedBodyScrolls?: boolean;
  /** Preserve Android's default fling dispatch for picker lists. */
  preserveAndroidListMomentum?: boolean;
  listRef?: RefObject<FlatList<ItemT> | null>;
  /** Render the body as a virtualized list while retaining the sheet's shared
   * UI-thread scroll/pull-down coordination. Use this for unbounded pickers;
   * ordinary short or preview bodies should keep using `children`. */
  listProps?: Omit<
    FlatListProps<ItemT>,
    | 'CellRendererComponent'
    | 'bounces'
    | 'contentContainerStyle'
    | 'onContentSizeChange'
    | 'onLayout'
    | 'onScroll'
    | 'scrollEnabled'
    | 'scrollEventThrottle'
    | 'showsVerticalScrollIndicator'
  > & {
    contentContainerStyle?: FlatListProps<ItemT>['contentContainerStyle'];
  };
  children?: ReactNode;
};

export function BottomSheet<ItemT = never>(props: BottomSheetProps<ItemT>) {
  const [snapshot, setSnapshot] = useState<BottomSheetProps<ItemT> | null>(
    props.visible ? props : null,
  );
  // Retain the last presented content while the native Modal animates out.
  // Conditional render-time state adjustment avoids an empty committed frame.
  if (props.visible && snapshot !== props) setSnapshot(props);
  const notifyClosed = props.onClosed;
  const onClosed = useCallback(() => {
    setSnapshot(null);
    notifyClosed?.();
  }, [notifyClosed]);
  if (!props.visible && !snapshot) return null;
  return (
    <BottomSheetSurface
      {...(props.visible ? props : (snapshot ?? props))}
      visible={props.visible}
      onClose={props.onClose}
      onClosed={onClosed}
      modalOverlay={props.modalOverlay}
    />
  );
}

import { actionMenuWidth } from './action-menu-width';
import { useMemo, useLayoutEffect, useRef, useState } from 'react';
import { Modal, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { useLanguageDirection } from '@/i18n/direction';

import { desktopChrome, spacing } from '@/theme';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IS_ELECTRON, desktopContextMenuPoint, type DesktopContextMenuEvent } from '@/lib/platform';

import {
  ACTION_MENU_ICON_SIZE,
  ACTION_MENU_METRICS,
  ActionMenuPanel,
  actionMenuChromeHeight,
  actionMenuHeight,
  type ActionMenuDensity,
  type ActionMenuItem,
} from './ActionMenuPanel';
import { useFocusedOverlayDismiss } from './use-focused-overlay-dismiss';

export type ContextMenuAnchor = {
  x: number;
  y: number;
  width?: number;
  height?: number;
};

export type ContextMenuItem = ActionMenuItem;
export type ContextMenuDensity = ActionMenuDensity;
export type ContextMenuPlacement = 'above' | 'below';
export const CONTEXT_MENU_ICON_SIZE = ACTION_MENU_ICON_SIZE;

type Props = {
  anchor: ContextMenuAnchor;
  items: ContextMenuItem[];
  onClose: () => void;
  align?: 'start' | 'end' | 'center';
  density?: ContextMenuDensity;
  placement?: ContextMenuPlacement | 'auto';
  /** Reports the resolved side so anchored content can avoid covering nearby labels. */
  onPlacementChange?: (placement: ContextMenuPlacement) => void;
  /** Keep the original press stream alive when a hold can continue into dragging. */
  inline?: boolean;
  /** Allow a secondary click outside to open a different context menu on web. */
  forwardOutsideContextMenu?: boolean;
};

/** Shared anchored menu; inline presentation preserves held gesture streams. */
export function ContextMenu({ inline = false, ...props }: Props) {
  useFocusedOverlayDismiss(true, props.onClose);
  if (inline) return <InlineContextMenu {...props} />;
  return <ModalContextMenu {...props} />;
}

function ModalContextMenu(props: Props) {
  const { onClose } = props;
  const { width, height } = useWindowDimensions();
  const initialWindow = useRef({ width, height });
  const [visible, setVisible] = useState(true);
  const pendingAction = useRef<ContextMenuItem['onPress'] | null>(null);

  useLayoutEffect(() => {
    // An anchor measured before rotating or resizing the iPad may no longer be valid.
    if (
      Platform.OS === 'ios' &&
      !pendingAction.current &&
      (width !== initialWindow.current.width || height !== initialWindow.current.height)
    ) {
      onClose();
    }
  }, [width, height, onClose]);

  function select(item: ContextMenuItem) {
    if (pendingAction.current) return;
    pendingAction.current = item.onPress;
    setVisible(false);
  }

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      onRequestClose={onClose}
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape']}
      onDismiss={() => {
        const action = pendingAction.current;
        if (!action) return;
        pendingAction.current = null;
        onClose();
        action();
      }}
    >
      {/* iOS must finish dismissing this modal before a command can open another. */}
      <ContextMenuOverlay {...props} onSelect={Platform.OS === 'ios' ? select : undefined} />
    </Modal>
  );
}

/** Measure the containing pane so global pointer anchors remain correct in split layouts. */
function InlineContextMenu(props: Props) {
  const root = useRef<View>(null);
  const [bounds, setBounds] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  return (
    <View
      ref={root}
      testID="inline-context-menu"
      style={styles.overlay}
      onLayout={() => {
        root.current?.measureInWindow((x, y, width, height) => setBounds({ x, y, width, height }));
      }}
    >
      {bounds ? (
        <ContextMenuOverlay
          {...props}
          viewportSize={bounds}
          anchor={{ ...props.anchor, x: props.anchor.x - bounds.x, y: props.anchor.y - bounds.y }}
        />
      ) : null}
    </View>
  );
}

/** Anchored menu inside an existing modal; never opens a second native modal. */
export function ContextMenuOverlay({
  anchor,
  items,
  onClose,
  align = 'start',
  density = 'pointer',
  placement = 'below',
  onPlacementChange,
  viewportSize,
  onSelect,
  forwardOutsideContextMenu = true,
}: Props & {
  viewportSize?: { width: number; height: number; x?: number; y?: number };
  onSelect?: (item: ContextMenuItem) => void;
}) {
  const window = useWindowDimensions();
  const { width, height } = viewportSize ?? window;
  const insets = useSafeAreaInsets();
  const direction = useLanguageDirection();
  const metrics = ACTION_MENU_METRICS[density];
  const measuredWidth = useMemo(() => actionMenuWidth(items, density), [items, density]);
  const originX = viewportSize?.x ?? 0;
  const originY = viewportSize?.y ?? 0;
  const leftEdge = metrics.edgeMargin + Math.max(0, insets.left - originX);
  const rightEdge =
    metrics.edgeMargin + Math.max(0, originX + width - (window.width - insets.right));
  const menuWidth = Math.min(measuredWidth, Math.max(0, width - leftEdge - rightEdge));
  const safeTop = IS_ELECTRON ? desktopChrome.titlebarHeight : insets.top;
  const topEdge = metrics.edgeMargin + Math.max(0, safeTop - originY);
  const bottomEdge =
    metrics.edgeMargin + Math.max(0, originY + height - (window.height - insets.bottom));
  const fullMenuHeight = actionMenuHeight(items, density);
  const menuHeight = Math.min(fullMenuHeight, Math.max(0, height - topEdge - bottomEdge));
  const anchoredLeft =
    align === 'center'
      ? anchor.x + (anchor.width ?? 0) / 2 - menuWidth / 2
      : align === 'end'
        ? anchor.x - menuWidth
        : anchor.x;
  const left = Math.max(leftEdge, Math.min(anchoredLeft, width - rightEdge - menuWidth));
  const gap = placement === 'auto' ? spacing.sm : 0;
  const above = anchor.y - gap - menuHeight;
  const below = anchor.y + (anchor.height ?? 0) + gap;
  const fitsAbove = above >= topEdge;
  const fitsBelow = below + menuHeight <= height - bottomEdge;
  const preferAbove =
    placement === 'above' ||
    (placement === 'auto' &&
      (fitsAbove ||
        (!fitsBelow &&
          anchor.y - topEdge > height - bottomEdge - anchor.y - (anchor.height ?? 0))));
  const top = Math.max(
    topEdge,
    Math.min(preferAbove ? above : below, height - bottomEdge - menuHeight),
  );

  useLayoutEffect(() => {
    onPlacementChange?.(preferAbove ? 'above' : 'below');
  }, [onPlacementChange, preferAbove]);

  function run(item: ContextMenuItem) {
    onClose();
    setTimeout(item.onPress, 0);
  }

  return (
    <View style={[styles.overlay, { direction, pointerEvents: 'box-none' }]}>
      <Pressable
        accessible={false}
        tabIndex={-1}
        style={[StyleSheet.absoluteFill, IS_ELECTRON && styles.desktopBackdrop]}
        onPress={onClose}
        {...(Platform.OS === 'web'
          ? {
              onContextMenu: (event: DesktopContextMenuEvent) => {
                event.preventDefault?.();
                event.stopPropagation?.();
                const point = forwardOutsideContextMenu ? desktopContextMenuPoint(event) : null;
                onClose();
                if (!point) return;
                // Let React remove the modal before delivering the new context request underneath it.
                setTimeout(() => {
                  document.elementFromPoint(point.x, point.y)?.dispatchEvent(
                    new MouseEvent('contextmenu', {
                      bubbles: true,
                      cancelable: true,
                      button: 2,
                      clientX: point.x,
                      clientY: point.y,
                    }),
                  );
                }, 0);
              },
            }
          : {})}
      />
      <ActionMenuPanel
        density={density}
        items={items}
        onSelect={onSelect ?? run}
        scrollableHeight={
          menuHeight < fullMenuHeight
            ? Math.max(0, menuHeight - actionMenuChromeHeight())
            : undefined
        }
        style={{
          position: 'absolute',
          top,
          [direction === 'rtl' ? 'end' : 'start']: left,
          width: menuWidth,
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    start: 0,
    end: 0,
    zIndex: 20,
    elevation: 20,
  },
  desktopBackdrop: {
    outlineWidth: 0,
  },
});

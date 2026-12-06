import { IS_ELECTRON } from '@/lib/platform';
import { spacing } from '@/theme';

import {
  CONTEXT_MENU_ICON_SIZE,
  ContextMenu,
  type ContextMenuAnchor,
  type ContextMenuItem,
} from './ContextMenu';

export type HeaderActionMenuItem = ContextMenuItem;

type Props = {
  visible: boolean;
  anchor: HeaderActionMenuAnchor | null;
  onClose: () => void;
  items: HeaderActionMenuItem[];
  align?: 'start' | 'end';
};

export type HeaderActionMenuAnchor = {
  x: number;
  /** Trigger bottom edge in window coordinates. */
  y: number;
};

export const HEADER_ACTION_MENU_ICON_SIZE = IS_ELECTRON
  ? CONTEXT_MENU_ICON_SIZE.pointer
  : CONTEXT_MENU_ICON_SIZE.touch;

/** Top-end ScreenHeader wrapper around the shared anchored action menu. */
export function HeaderActionMenu({ visible, anchor, onClose, items, align = 'end' }: Props) {
  if (!visible || !anchor) return null;

  return (
    <ContextMenu
      anchor={{ x: anchor.x, y: anchor.y + spacing.xs } satisfies ContextMenuAnchor}
      align={align}
      density={IS_ELECTRON ? 'pointer' : 'touch'}
      items={items}
      onClose={onClose}
      forwardOutsideContextMenu={false}
    />
  );
}

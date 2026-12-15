export type PointerAnchor = { x: number; y: number };

type PlacementInput = {
  anchor: PointerAnchor;
  safeLeft: number;
  safeRight: number;
  safeTop: number;
  safeBottom: number;
  menuWidth: number;
  menuHeight: number;
  pillWidth: number;
  pillHeight: number;
  showPill: boolean;
  /** Gap between the pointer and the menu. */
  gap: number;
  /** Tighter gap between the pill and the menu when they stack on the same
   * side — there they read as one cluster, not two separate surfaces. */
  stackedGap: number;
};

export type DesktopMessageMenuPlacement = {
  menuLeft: number;
  menuTop: number;
  menuHeight: number;
  pillLeft: number;
  pillTop: number;
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)));
}

function placeNearPointer(
  pointer: number,
  extent: number,
  safeStart: number,
  safeEnd: number,
  gap: number,
): number {
  const afterPointer = pointer + gap;
  if (afterPointer + extent <= safeEnd) return Math.max(safeStart, afterPointer);
  return clamp(pointer - gap - extent, safeStart, safeEnd - extent);
}

/** Keep a gap between the invocation point and any painted surface. */
function clearsPointer(start: number, extent: number, pointer: number, gap: number): boolean {
  return start + extent <= pointer - gap || start >= pointer + gap;
}

/** Place Electron's action menu and reaction pill beside the context-menu pointer. */
export function placeDesktopMessageActionMenu({
  anchor,
  safeLeft,
  safeRight,
  safeTop,
  safeBottom,
  menuWidth,
  menuHeight: requestedMenuHeight,
  pillWidth,
  pillHeight,
  showPill,
  gap,
  stackedGap,
}: PlacementInput): DesktopMessageMenuPlacement {
  const menuHeight = Math.min(requestedMenuHeight, Math.max(0, safeBottom - safeTop));
  const menuLeft = placeNearPointer(anchor.x, menuWidth, safeLeft, safeRight, gap);
  const menuTop = placeNearPointer(anchor.y, menuHeight, safeTop, safeBottom, gap);
  const menuClearsX = clearsPointer(menuLeft, menuWidth, anchor.x, gap);
  const menuClear = menuClearsX || clearsPointer(menuTop, menuHeight, anchor.y, gap);
  const abovePointerBottom = Math.min(safeBottom, anchor.y - gap);
  const belowPointerTop = Math.max(safeTop, anchor.y + gap);
  const roomAbove = Math.max(0, abovePointerBottom - safeTop);
  const roomBelow = Math.max(0, safeBottom - belowPointerTop);
  const preferAbove = roomAbove > roomBelow;

  if (!showPill) {
    const height = menuClear ? menuHeight : Math.min(menuHeight, Math.max(roomAbove, roomBelow));
    const top = menuClear ? menuTop : preferAbove ? abovePointerBottom - height : belowPointerTop;
    return { menuLeft, menuTop: top, menuHeight: height, pillLeft: menuLeft, pillTop: top };
  }

  const pillLeft = clamp(menuLeft, safeLeft, safeRight - pillWidth);
  const stackHeight = menuHeight + stackedGap + pillHeight;
  // Keep reactions closest to the click when both surfaces open above it.
  const abovePointer = abovePointerBottom - stackHeight;
  const stackAbove =
    abovePointer >= safeTop
      ? {
          menuLeft,
          menuTop: abovePointer,
          menuHeight,
          pillLeft,
          pillTop: abovePointer + menuHeight + stackedGap,
        }
      : undefined;
  if (menuTop < anchor.y && stackAbove) return stackAbove;

  let separatedPillTop: number | undefined;
  if (menuClear) {
    const pillClearsX = clearsPointer(pillLeft, pillWidth, anchor.x, gap);
    const aboveMenu = menuTop - stackedGap - pillHeight;
    const belowMenu = menuTop + menuHeight + stackedGap;
    const upperPillTop = pillClearsX
      ? aboveMenu
      : Math.min(aboveMenu, abovePointerBottom - pillHeight);
    const lowerPillTop = pillClearsX ? belowMenu : Math.max(belowMenu, belowPointerTop);
    // If the menu already clears the pointer horizontally, it can follow the
    // wider pill vertically and keep the stack together.
    if (upperPillTop >= safeTop && (menuClearsX || upperPillTop === aboveMenu)) {
      const top = menuClearsX ? upperPillTop + pillHeight + stackedGap : menuTop;
      return { menuLeft, menuTop: top, menuHeight, pillLeft, pillTop: upperPillTop };
    }
    const lowerPillFits = lowerPillTop + pillHeight <= safeBottom;
    if (lowerPillFits && (menuClearsX || lowerPillTop === belowMenu)) {
      const top = menuClearsX ? lowerPillTop - stackedGap - menuHeight : menuTop;
      return { menuLeft, menuTop: top, menuHeight, pillLeft, pillTop: lowerPillTop };
    }
    separatedPillTop =
      upperPillTop >= safeTop ? upperPillTop : lowerPillFits ? lowerPillTop : undefined;
  }
  if (stackAbove) return stackAbove;

  // A wider window can keep the whole stack beside the pointer when it lacks
  // vertical room near the preferred anchor.
  const stackWidth = Math.max(menuWidth, pillWidth);
  const sideLeft = placeNearPointer(anchor.x, stackWidth, safeLeft, safeRight, gap);
  if (stackHeight <= safeBottom - safeTop && clearsPointer(sideLeft, stackWidth, anchor.x, gap)) {
    const top = clamp(menuTop - stackedGap - pillHeight, safeTop, safeBottom - stackHeight);
    return {
      menuLeft: sideLeft,
      menuTop: top + pillHeight + stackedGap,
      menuHeight,
      pillLeft: sideLeft,
      pillTop: top,
    };
  }
  if (separatedPillTop !== undefined) {
    return { menuLeft, menuTop, menuHeight, pillLeft, pillTop: separatedPillTop };
  }

  // Give the menu the roomier side. Stack together only if the pill will
  // not fit on the other side, and scroll the menu to fit the available room.
  const split = (preferAbove ? roomBelow : roomAbove) >= pillHeight;
  const height = Math.min(
    menuHeight,
    Math.max(0, Math.max(roomAbove, roomBelow) - (split ? 0 : pillHeight + stackedGap)),
  );
  if (split) {
    return {
      menuLeft,
      menuTop: preferAbove ? abovePointerBottom - height : belowPointerTop,
      menuHeight: height,
      pillLeft,
      pillTop: preferAbove ? belowPointerTop : abovePointerBottom - pillHeight,
    };
  }

  const top = preferAbove ? abovePointerBottom - height - stackedGap - pillHeight : belowPointerTop;
  return {
    menuLeft,
    menuTop: preferAbove ? top : top + pillHeight + stackedGap,
    menuHeight: height,
    pillLeft,
    pillTop: preferAbove ? top + height + stackedGap : top,
  };
}

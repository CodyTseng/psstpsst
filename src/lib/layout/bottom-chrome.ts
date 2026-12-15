import { IS_ELECTRON, IS_IOS } from '@/lib/platform';
import { bottomChrome, floatingTabBar } from '@/theme/layout';
import { spacing } from '@/theme/spacing';

/** Mobile bottom chrome keeps a small fallback inset when no home-indicator
 * inset is reported. Electron has no system bottom safe area. */
export function getBottomChromeInset(safeAreaBottom: number, isElectron = IS_ELECTRON): number {
  return isElectron ? 0 : Math.max(safeAreaBottom, bottomChrome.mobileFallbackInset);
}

/** Let the resting iOS composer use the upper edge of the home-indicator inset. */
export function getComposerBottomInset(
  safeAreaBottom: number,
  isIOS = IS_IOS,
  wideRail = false,
): number {
  // The vertical tab capsule ends one spacing step below the usual iOS composer.
  const overlap = isIOS ? 6 + (wideRail ? spacing.xs : 0) : 0;
  return getBottomChromeInset(safeAreaBottom - overlap);
}

/** Shared by the absolute tab bar and its scrollable screens. */
export function getFloatingTabBarLayout(safeAreaBottom: number, isElectron = IS_ELECTRON) {
  const surfaceHeight = isElectron
    ? floatingTabBar.desktopSurfaceHeight
    : floatingTabBar.mobileSurfaceHeight;
  const top = spacing.xs;
  const bottom = isElectron
    ? floatingTabBar.desktopBottomGap
    : getBottomChromeInset(safeAreaBottom, isElectron) + floatingTabBar.mobileBottomGap;
  return { surfaceHeight, top, bottom, height: top + surfaceHeight + bottom };
}

// Two neighbouring slots share a gap. The track adds the missing half at each end.
export const tabSlotInset = spacing.xs / 2;

export function getTabHighlightLayout(width: number, tabCount: number) {
  const slotWidth = Math.max(0, width - 2 * tabSlotInset) / tabCount;
  return { slotWidth, highlightWidth: Math.max(0, slotWidth - 2 * tabSlotInset) };
}

/** Centre the capped surface within the pane's usable horizontal space. */
export function getFloatingTabBarHorizontalInsets(
  width: number,
  safeArea: { left: number; right: number },
  wide = false,
  isRTL = false,
) {
  const left = spacing.lg + (wide && isRTL ? 0 : safeArea.left);
  const right = spacing.lg + (wide && !isRTL ? 0 : safeArea.right);
  const extra = Math.max(0, (width - left - right - floatingTabBar.maxWidth) / 2);
  return { left: left + extra, right: right + extra };
}

/** The iOS tab controller includes its bar in the screen-local safe area. */
export function getTabBarBottomClearance(safeAreaBottom: number) {
  return IS_IOS ? safeAreaBottom : getFloatingTabBarLayout(safeAreaBottom).height;
}

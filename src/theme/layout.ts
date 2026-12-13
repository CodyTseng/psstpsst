import { DESKTOP_OS } from '@/lib/platform';
import { desktopChromeForPlatform } from './desktop-chrome';
import { iconSize } from './icons';
import { spacing } from './spacing';

/** Responsive two-pane shell geometry. These are layout dimensions rather than
 * spacing values. Touch layouts retain a wider primary pane, while Electron
 * gives more of the window to the active detail surface. */
export const wideLayout = {
  minWidth: 600,
  minHeight: 600,
  primaryFraction: 0.4,
  primaryMinWidth: 280,
  primaryMaxWidth: 560,
  detailMinWidth: 280,
  primaryDesktopWidth: 320,
  primaryDesktopMinWidth: 280,
  detailDesktopMinWidth: 280,
  paneResizeHandleWidth: 8,
  paneResizeTouchWidth: 48,
  paneResizeIndicatorWidth: 4,
  paneResizeIndicatorHeight: 32,
  paneResizeKeyboardStep: 16,
  onboardingArtworkWidth: '44%',
  onboardingArtworkMaxWidth: 480,
} as const;

/** Maximum widths for surfaces that should not stretch with the window. */
export const contentWidth = {
  action: 384,
  messageCard: 320,
  focused: 480,
  compactSheet: 480,
  sheet: 480,
  toast: 480,
  dialog: 320,
} as const;

/** Responsive conversation-media gallery geometry shared across runtimes. */
export const mediaGrid = {
  minColumns: 3,
} as const;

/** Bottom chrome geometry outside the fixed composer row. */
export const bottomChrome = {
  mobileFallbackInset: 12,
} as const;

export const floatingTabBar = {
  mobileSurfaceHeight: 60,
  desktopSurfaceHeight: 48,
  mobileBottomGap: spacing.xs,
  desktopBottomGap: spacing.md / 2,
  maxWidth: contentWidth.action,
  iconLabelGap: 2,
} as const;

/** Electron geometry is shared with the main process for stable initial chrome. */
export const desktopChrome = desktopChromeForPlatform(DESKTOP_OS);

const mobileControlHeight = 44;
const desktopControlHeight = 36;

function controlSizes(controlHeight: number, composerPaddingTop: number, composerPaddingBottom = composerPaddingTop) {
  return {
    bottomBarHeight: controlHeight + composerPaddingTop + composerPaddingBottom,
    composerPaddingTop,
    composerPaddingBottom,
    searchBarHeight: controlHeight,
    headerActionSize: controlHeight,
    composerActionSize: controlHeight,
    iconButtonSize: controlHeight,
    inputHeight: controlHeight,
    segmentedControlHeight: controlHeight,
  } as const;
}

/** Mobile remains touch-roomy; Electron uses a tighter information density. */
export const density = {
  mobile: {
    ...controlSizes(mobileControlHeight, spacing.sm),
    headerHeight: 56,
    conversationRowHeight: 72,
    conversationRowAvatarSize: 44,
    conversationAvatarSize: 44,
    conversationRowHorizontalPadding: spacing.lg,
    conversationRowIconGap: spacing.md,
    inAppNotificationAvatarSize: 32,
    conversationStatusIconSize: 18,
    headerActionIconSize: iconSize.standard,
    tabIconSize: 24,
    multilineInputMinHeight: 96,
    inputHorizontalPadding: 14,
    cardPadding: 16,
    toggleTrackWidth: 50,
    toggleTrackHeight: 30,
    contactRowHeight: 56,
    contactAvatarSize: 40,
    sectionHeaderHeight: 34,
    chatNoticeVerticalPadding: 10,
    listRowHeight: 56,
    listRowCompactHeight: 44,
    listRowTwoLineHeight: 64,
    listRowHorizontalPadding: 18,
    listRowIconGap: 14,
    profileActionSize: 56,
    profileActionWidth: 64,
    settingsIdentityAvatarSize: 64,
    settingsIdentityPadding: 14,
    settingsIdentityGap: 14,
    detailRowHorizontalPadding: 14,
    detailRowVerticalPadding: 11,
    mediaGridMinCellSize: 144,
    accentSwatchSize: 44,
    accentSwatchDotSize: 34,
    selectedRecipientAvatarSize: 48,
    selectedRecipientWidth: 56,
    shareRecipientSummaryAvatarSize: 32,
    messageDeliveryStatusInset: 6,
    selectedControlRingWidth: 1,
    countBadge: {
      sm: { size: 18, horizontalPadding: 4 },
      md: { size: 20, horizontalPadding: 6 },
    },
    button: {
      sm: { height: mobileControlHeight, horizontalPadding: 14, verticalPadding: 4 },
      md: { height: mobileControlHeight, horizontalPadding: 18, verticalPadding: 8 },
      xl: { height: 64, horizontalPadding: 22, verticalPadding: 8 },
    },
  },
  desktop: {
    ...controlSizes(
      desktopControlHeight,
      spacing.md / 2,
      floatingTabBar.desktopBottomGap + (floatingTabBar.desktopSurfaceHeight - desktopControlHeight) / 2,
    ),
    headerHeight: 48,
    conversationRowHeight: 56,
    conversationRowAvatarSize: 36,
    conversationAvatarSize: 32,
    conversationRowHorizontalPadding: spacing.lg,
    conversationRowIconGap: spacing.sm,
    inAppNotificationAvatarSize: 32,
    conversationStatusIconSize: 16,
    headerActionIconSize: iconSize.inline,
    tabIconSize: iconSize.inline,
    multilineInputMinHeight: 80,
    inputHorizontalPadding: 12,
    cardPadding: 12,
    toggleTrackWidth: 44,
    toggleTrackHeight: 26,
    contactRowHeight: 48,
    contactAvatarSize: 36,
    sectionHeaderHeight: 32,
    chatNoticeVerticalPadding: 10,
    listRowHeight: 48,
    listRowCompactHeight: 36,
    listRowTwoLineHeight: 56,
    listRowHorizontalPadding: 16,
    listRowIconGap: 12,
    profileActionSize: 48,
    profileActionWidth: 56,
    settingsIdentityAvatarSize: 52,
    settingsIdentityPadding: 12,
    settingsIdentityGap: 12,
    detailRowHorizontalPadding: 12,
    detailRowVerticalPadding: 8,
    mediaGridMinCellSize: 128,
    accentSwatchSize: 36,
    accentSwatchDotSize: 28,
    selectedRecipientAvatarSize: 40,
    selectedRecipientWidth: 48,
    shareRecipientSummaryAvatarSize: 28,
    messageDeliveryStatusInset: 6,
    selectedControlRingWidth: 1,
    countBadge: {
      sm: { size: 16, horizontalPadding: 4 },
      md: { size: 20, horizontalPadding: 6 },
    },
    button: {
      sm: { height: desktopControlHeight, horizontalPadding: 12, verticalPadding: 4 },
      md: { height: desktopControlHeight, horizontalPadding: 16, verticalPadding: 6 },
      xl: { height: 48, horizontalPadding: 16, verticalPadding: 6 },
    },
  },
} as const;

export const androidDensity = {
  ...density.mobile,
  ...controlSizes(
    mobileControlHeight,
    spacing.sm,
    floatingTabBar.mobileBottomGap + (floatingTabBar.mobileSurfaceHeight - mobileControlHeight) / 2,
  ),
} as const;

export const iosDensity = {
  ...density.mobile,
  ...controlSizes(mobileControlHeight, spacing.sm, 0),
} as const;

/** Compact desktop utility windows reserve an identity column beside their content. */
export const desktopUtility = {
  iconSize: 64,
} as const;

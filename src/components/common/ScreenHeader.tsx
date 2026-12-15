import { useState } from 'react';
import {
  type LayoutChangeEvent,
  type TextStyle,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useHeaderLayout, useHeaderTopInset, usePageGutter } from '@/hooks/use-header-top-inset';
import { SystemRail, useSystemRail, type RailItem } from '@/components/navigation/SystemRail';

import { backSafely } from '@/lib/navigation';
import { headerHeight, spacing, uiDensity, useThemeColors } from '@/theme';

import { AppText } from './AppText';
import { ChromeBackdrop } from './ChromeBackdrop';
import { CenteredHeaderTitle } from './CenteredHeaderTitle';
import { HeaderBackButton } from './HeaderBackButton';

type Props = {
  /** Screen title. Omit for a bare back bar (e.g. over a large-title body). */
  title?: string;
  titleStyle?: TextStyle;
  /** A primary tab with no back action by default. */
  tabRoot?: boolean;
  /** Optional interactive title control. Takes precedence over
   * `title`; use an `AppButton variant="text"` with `labelVariant="subtitle"`
   * (the wallet selector, DESIGN §8). */
  titleControl?: React.ReactNode;
  /** Interactive title control that needs the measured width between both action rails. */
  renderTitleControl?: (availableWidth: number) => React.ReactNode;
  /** Defaults to `backSafely()`. */
  onBack?: () => void;
  /** Optional trailing accessory (an `IconButton plain` or `AppButton
   * variant="text"`); balances the back chevron. */
  right?: React.ReactNode;
  railItems?: RailItem[];
  /** A dismiss action replaces the custom leading controls on the system rail. */
  railClose?: () => void;
  /** Symmetric title clearance for wider accessory groups. */
  titleSideInset?: number;
  /** Optional leading accessory, after Back on a pushed screen. */
  left?: React.ReactNode;
  /** Set to false for screens without a parent to pop to. */
  back?: boolean;
  /** Reserve layout space above the content and paint an opaque page background. */
  inFlow?: boolean;
  /** Remove the chrome backdrop and use overlay foregrounds above media. */
  overMedia?: boolean;
  /** Skip material when this screen has no scrolling content. */
  frosted?: boolean;
  /** Additional top clearance reserved for platform-owned window controls. */
  topOffset?: number;
};

/** Total content clearance for the status area and title row. */
export function useScreenHeaderClearance() {
  return headerHeight + useHeaderTopInset();
}

/**
 * The one navigation bar for **every screen** — pushed pages (New chat, Add
 * contact, Servers, …) and the **tab roots** (Chats, Contacts, Settings).
 * Tab roots lead with their title. Pushed screens keep equally sized
 * clearances around the centered title.
 */
export function ScreenHeader({
  title,
  titleStyle,
  tabRoot = false,
  titleControl,
  renderTitleControl,
  titleSideInset = spacing['3xl'] + spacing.xl,
  onBack,
  right,
  railItems,
  railClose,
  left,
  back = !tabRoot,
  inFlow = false,
  overMedia = false,
  frosted = true,
  topOffset = 0,
}: Props) {
  const c = useThemeColors();
  const header = useHeaderLayout();
  const gutter = usePageGutter();
  const rail = useSystemRail(tabRoot);
  const close = rail ? railClose : undefined;
  const railBack = rail && back && !left && !close;
  const railActions = rail && !!railItems?.length;
  const topInset = header.top + topOffset;
  const height = headerHeight + topInset + header.bottom;
  const actionInsets = {
    paddingStart: gutter + header.start,
    paddingEnd: gutter + header.end,
  };
  const [leadingWidth, setLeadingWidth] = useState(0);
  const [trailingWidth, setTrailingWidth] = useState(0);
  const [titleWidth, setTitleWidth] = useState(0);
  const { width } = useWindowDimensions();
  const start = Math.max(
    titleSideInset,
    actionInsets.paddingStart +
      (!close && !railBack && (back || left) ? leadingWidth : 0) +
      spacing.xs,
  );
  const end = Math.max(
    titleSideInset,
    actionInsets.paddingEnd + (right && !railActions ? trailingWidth : 0) + spacing.xs,
  );
  const symmetric = Math.max(start, end);
  // A long translated action beside the clock can consume the middle third.
  // Use the actual free space instead of mirroring the clock on both sides.
  const centeredInset =
    (header.start || header.end) && symmetric > width / 3 ? { start, end } : symmetric;
  const hasTitleControl = !!(titleControl || renderTitleControl);
  const onTitleLayout = renderTitleControl
    ? ({ nativeEvent: { layout } }: LayoutChangeEvent) => setTitleWidth(layout.width)
    : undefined;
  const titleContent = hasTitleControl ? (
    // Let compact controls hug their content within the measured slot.
    <View style={{ maxWidth: '100%', alignSelf: tabRoot ? 'flex-start' : 'center' }}>
      {renderTitleControl ? (titleWidth > 0 ? renderTitleControl(titleWidth) : null) : titleControl}
    </View>
  ) : title ? (
    <AppText
      variant={tabRoot ? 'title' : 'subtitle'}
      weight="semibold"
      numberOfLines={1}
      align={tabRoot ? 'start' : 'center'}
      ellipsizeMode="tail"
      style={{
        color: overMedia ? c.onOverlay : c.text,
        userSelect: 'none',
        maxWidth: '100%',
        flexShrink: 1,
        ...titleStyle,
      }}
    >
      {title}
    </AppText>
  ) : null;
  const leadingActions = (
    <View
      style={[styles.passThrough, styles.leadingActions]}
      onLayout={
        !tabRoot && (back || left)
          ? ({ nativeEvent: { layout } }) => setLeadingWidth(layout.width)
          : undefined
      }
    >
      {back && !railBack ? <HeaderBackButton onBack={onBack ?? backSafely} /> : null}
      {close ? null : left}
    </View>
  );
  const trailingActions =
    right && !railActions ? (
      <View
        style={styles.trailingActions}
        onLayout={
          tabRoot ? undefined : ({ nativeEvent: { layout } }) => setTrailingWidth(layout.width)
        }
      >
        {right}
      </View>
    ) : null;

  return (
    <View
      style={[
        tabRoot && styles.passThrough,
        {
          height,
          ...(!inFlow && { position: 'absolute', top: 0, start: 0, end: 0 }),
          zIndex: 1,
        },
      ]}
    >
      {railBack || railActions || close ? (
        <SystemRail
          onClose={close}
          onBack={railBack ? (onBack ?? backSafely) : undefined}
          items={railActions ? railItems : undefined}
        />
      ) : null}
      {overMedia ? null : (
        <ChromeBackdrop
          frosted={!inFlow && frosted}
          scrollbarOcclusion={inFlow ? undefined : 'top'}
          floatingFadeHeight={inFlow ? undefined : height}
        />
      )}
      <View
        style={[
          styles.passThrough,
          {
            position: 'absolute',
            top: topInset,
            start: 0,
            end: 0,
            height: headerHeight,
            justifyContent: 'center',
          },
        ]}
      >
        {tabRoot ? (
          <View style={[styles.passThrough, styles.actionRow, actionInsets, styles.tabRow]}>
            {back || left ? leadingActions : null}
            <View style={[styles.passThrough, styles.tabTitle]} onLayout={onTitleLayout}>
              {titleContent}
            </View>
            {trailingActions}
          </View>
        ) : (
          <>
            {titleContent ? (
              <CenteredHeaderTitle
                sideInset={centeredInset}
                interactive={hasTitleControl}
                onContentLayout={onTitleLayout}
              >
                {titleContent}
              </CenteredHeaderTitle>
            ) : null}
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.passThrough,
                styles.actionRow,
                actionInsets,
                styles.pushedRow,
              ]}
            >
              {leadingActions}
              {trailingActions}
            </View>
          </>
        )}
      </View>
    </View>
  );
}

// React Native Web compiles box-none into CSS child selectors only for
// registered styles; an inline box-none value leaves the overlay hit-testable.
const styles = StyleSheet.create({
  passThrough: { pointerEvents: 'box-none' },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  leadingActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  trailingActions: { height: uiDensity.headerActionSize, justifyContent: 'center', flexShrink: 0 },
  pushedRow: { justifyContent: 'space-between' },
  tabRow: { gap: spacing.sm },
  tabTitle: { flex: 1, minWidth: 0, alignItems: 'flex-start', justifyContent: 'center' },
});

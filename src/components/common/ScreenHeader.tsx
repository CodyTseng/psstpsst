import { useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { backSafely } from '@/lib/navigation';
import { headerHeight, spacing, uiDensity, useThemeColors } from '@/theme';

import { AppText } from './AppText';
import { ChromeBackdrop } from './ChromeBackdrop';
import { CenteredHeaderTitle } from './CenteredHeaderTitle';
import { HeaderBackButton } from './HeaderBackButton';

type Props = {
  /** Screen title. Omit for a bare back bar (e.g. over a large-title body). */
  title?: string;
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
  return headerHeight + useSafeAreaInsets().top;
}

/**
 * The one navigation bar for **every screen** — pushed pages (New chat, Add
 * contact, Servers, …) and the **tab roots** (Chats, Contacts, Settings).
 * Tab roots lead with their title. Pushed screens keep equally sized
 * clearances around the centered title.
 */
export function ScreenHeader({
  title,
  tabRoot = false,
  titleControl,
  renderTitleControl,
  titleSideInset = spacing['3xl'] + spacing.xl,
  onBack,
  right,
  left,
  back = !tabRoot,
  inFlow = false,
  overMedia = false,
  frosted = true,
  topOffset = 0,
}: Props) {
  const c = useThemeColors();
  const insets = useSafeAreaInsets();
  // Cover the transparent desktop titlebar while keeping actions below it.
  const topInset = insets.top + topOffset;
  const height = headerHeight + topInset;
  const [leadingWidth, setLeadingWidth] = useState(0);
  const [trailingWidth, setTrailingWidth] = useState(0);
  const [titleWidth, setTitleWidth] = useState(0);
  const actionWidth = Math.max(back || left ? leadingWidth : 0, right ? trailingWidth : 0);
  const centeredInset = Math.max(titleSideInset, actionWidth + spacing.lg + spacing.xs);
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
      {back ? <HeaderBackButton onBack={onBack ?? backSafely} overMedia={overMedia} /> : null}
      {left}
    </View>
  );
  const trailingActions = right ? (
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
          <View style={[styles.passThrough, styles.actionRow, styles.tabRow]}>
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
    paddingStart: spacing.lg,
    paddingEnd: spacing.lg,
  },
  leadingActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  trailingActions: { height: uiDensity.headerActionSize, justifyContent: 'center', flexShrink: 0 },
  pushedRow: { justifyContent: 'space-between' },
  tabRow: { gap: spacing.sm },
  tabTitle: { flex: 1, minWidth: 0, alignItems: 'flex-start', justifyContent: 'center' },
});

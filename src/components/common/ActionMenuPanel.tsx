import { Fragment, type ReactNode } from 'react';
import { ScrollView, StyleSheet, type StyleProp, View, type ViewStyle } from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { IS_IOS } from '@/lib/platform';
import { usesOpaqueFloatingMaterial } from '@/theme/floating-material';
import { useFloatingSeparatorColor } from '@/theme/floating-separator';
import { iconSize } from '@/theme/icons';
import {
  pointerActionMenuRadius,
  radius,
  spacing,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';

import { AppText } from './AppText';
import { FloatingMaterial, GlassSurface } from './FloatingMaterial';

export type ActionMenuItem = {
  key: string;
  title: string;
  icon: ReactNode;
  onPress: () => void;
  tone?: 'default' | 'danger';
  selected?: boolean;
  disabled?: boolean;
  /** Start a new semantic action group above this item. */
  separatorBefore?: boolean;
};

export type ActionMenuDensity = 'pointer' | 'touch';

export const ACTION_MENU_METRICS = {
  pointer: {
    width: 184,
    rowHeight: 34,
    iconGap: 10,
    rowPaddingH: 12,
    edgeMargin: spacing.sm,
    radius: pointerActionMenuRadius,
    highlightInset: spacing.xs / 2,
  },
  touch: {
    width: 216,
    rowHeight: 50,
    iconGap: 14,
    rowPaddingH: 18,
    edgeMargin: spacing.lg,
    radius: radius['2xl'] + spacing.xs,
    highlightInset: spacing.xs,
  },
} as const;

export const ACTION_MENU_ICON_SIZE = {
  pointer: iconSize.compact,
  touch: iconSize.control,
} as const;

export const ACTION_MENU_PADDING = spacing.xs;
const SEPARATOR_MARGIN = spacing.xs;

export function actionMenuRowPadding(density: ActionMenuDensity): number {
  const { rowHeight, rowPaddingH } = ACTION_MENU_METRICS[density];
  return usesOpaqueFloatingMaterial()
    ? (rowHeight - ACTION_MENU_ICON_SIZE[density]) / 2
    : rowPaddingH - ACTION_MENU_PADDING;
}

export function actionMenuChromeHeight(): number {
  const border = usesOpaqueFloatingMaterial() ? 0 : StyleSheet.hairlineWidth;
  return (ACTION_MENU_PADDING + border) * 2;
}

export function actionMenuHeight(items: ActionMenuItem[], density: ActionMenuDensity): number {
  const metrics = ACTION_MENU_METRICS[density];
  const separatorCount = items.slice(1).filter((item) => item.separatorBefore).length;
  return (
    actionMenuChromeHeight() +
    items.length * metrics.rowHeight +
    separatorCount * (StyleSheet.hairlineWidth + 2 * SEPARATOR_MARGIN)
  );
}

type Props = {
  items: ActionMenuItem[];
  density?: ActionMenuDensity;
  onSelect?: (item: ActionMenuItem) => void;
  style?: StyleProp<ViewStyle>;
  scrollableHeight?: number;
};

/** Shared menu chrome and rows; callers own only overlay and positioning. */
export function ActionMenuPanel({
  items,
  density = 'pointer',
  onSelect,
  style,
  scrollableHeight,
}: Props) {
  const c = useThemeColors();
  const separatorColor = useFloatingSeparatorColor();
  const surfaceShadow = useSurfaceShadow();
  const metrics = ACTION_MENU_METRICS[density];
  const uniformPadding = usesOpaqueFloatingMaterial();
  const contentInset = IS_IOS ? 0 : StyleSheet.hairlineWidth;
  const highlightInset = uniformPadding ? 0 : metrics.highlightInset;
  const highlightStyle: ViewStyle = {
    position: 'absolute',
    top: highlightInset,
    bottom: highlightInset,
    left: highlightInset,
    right: highlightInset,
    borderRadius: metrics.rowHeight / 2 - highlightInset,
    backgroundColor: c.interactionOverlay,
    pointerEvents: 'none',
  };

  const rows = items.map((item, index) => (
    <Fragment key={item.key}>
      {index > 0 && item.separatorBefore ? (
        <View
          style={{
            height: StyleSheet.hairlineWidth,
            marginHorizontal: spacing.sm,
            marginVertical: SEPARATOR_MARGIN,
            backgroundColor: separatorColor,
          }}
        />
      ) : null}
      <Pressable
        accessibilityRole={item.selected === undefined ? 'button' : 'radio'}
        aria-checked={item.selected}
        accessibilityState={{ checked: item.selected, disabled: item.disabled }}
        disabled={item.disabled}
        onPress={() => (onSelect ? onSelect(item) : item.onPress())}
        fallbackHoverOpacity={false}
        style={{
          height: metrics.rowHeight,
          flexDirection: 'row',
          alignItems: 'center',
          gap: metrics.iconGap,
          marginHorizontal: uniformPadding ? 0 : ACTION_MENU_PADDING,
          paddingHorizontal: actionMenuRowPadding(density),
          opacity: item.disabled ? 0.5 : 1,
        }}
      >
        {({ pressed }) => (
          <>
            {pressed && !item.disabled ? <View style={highlightStyle} /> : null}
            {item.icon}
            <AppText
              variant="body"
              numberOfLines={1}
              style={{
                flex: 1,
                color: item.tone === 'danger' ? c.danger : c.text,
              }}
            >
              {item.title}
            </AppText>
          </>
        )}
      </Pressable>
    </Fragment>
  ));

  return (
    <View
      accessibilityViewIsModal
      style={[
        surfaceShadow,
        {
          width: metrics.width,
          borderRadius: metrics.radius,
        },
        IS_IOS && {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: c.border,
          overflow: 'hidden',
        },
        style,
      ]}
    >
      {IS_IOS ? (
        <GlassSurface color={c.surfaceElevated} cornerRadius={metrics.radius} />
      ) : (
        <FloatingMaterial cornerRadius={metrics.radius} />
      )}
      <View
        style={{
          borderRadius: metrics.radius,
          overflow: 'hidden',
          paddingHorizontal: uniformPadding ? ACTION_MENU_PADDING : contentInset,
          paddingVertical: uniformPadding
            ? ACTION_MENU_PADDING
            : ACTION_MENU_PADDING + contentInset,
        }}
      >
        {scrollableHeight === undefined ? (
          rows
        ) : (
          <ScrollView style={{ maxHeight: scrollableHeight }} keyboardShouldPersistTaps="handled">
            {rows}
          </ScrollView>
        )}
      </View>
    </View>
  );
}

import { useContext } from 'react';
import {
  ActivityIndicator,
  type PressableProps,
  StyleSheet,
  type TextProps,
  View,
} from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { usesOpaqueFloatingMaterial } from '@/theme/floating-material';

import { AppText } from './AppText';
import { FloatingMaterial, GlassSurface } from './FloatingMaterial';
import { ButtonGroupFeedbackContext, InteractionOverlay } from './InteractionOverlay';
import { radius, uiDensity, useThemeColors, type FontWeight } from '@/theme';

type Variant =
  'primary' | 'secondary' | 'overlay' | 'floating' | 'ghost' | 'text' | 'accentText' | 'danger';
type Size = keyof typeof uiDensity.button;

type Props = Omit<PressableProps, 'children' | 'style'> & {
  /** Button text. Optional so the button can be icon-only (e.g. a back control
   * that carries a chevron + an occasional count); pass `accessibilityLabel`
   * for that case. */
  label?: string;
  variant?: Variant;
  /** Use the semantic fill as a Liquid Glass tint where supported. */
  tintedGlass?: boolean;
  size?: Size;
  loading?: boolean;
  iconLeft?: React.ReactNode;
  iconRight?: React.ReactNode;
  labelVariant?: 'body' | 'caption' | 'subtitle' | 'title' | 'display' | 'amount' | 'code';
  labelWeight?: FontWeight;
  /** Foreground override for text over a specific surface. */
  labelColor?: string;
  labelNumberOfLines?: TextProps['numberOfLines'];
  /** Keep label geometry while a contextual overlay temporarily hides its caption. */
  labelHidden?: boolean;
  labelEllipsizeMode?: TextProps['ellipsizeMode'];
  /** Selected tab surface: accent-soft fill with an inset accent outline. */
  selected?: boolean;
  orientation?: 'horizontal' | 'vertical';
  /** Artwork-led actions dim only their icons, keeping labels and canvas unchanged. */
  interactionFeedback?: 'surface' | 'iconOpacity';
  contentAlign?: 'center' | 'baseline';
  contentJustify?: 'center' | 'start' | 'between';
  fullWidth?: boolean;
  /** Fill a column wrapper so side-by-side actions match the tallest label. */
  fillHeight?: boolean;
  /** Standard buttons are capsules. Use `lg` for keypads and `sm` for compact
   * desktop utilities. Unframed artwork tiles use `none`. */
  corner?: 'sm' | 'lg' | 'full' | 'none';
  /** Icon-button parity: instead of the text-button height + wide horizontal
   * padding, hug the content with an **equal inset on all four sides** (like
   * `IconButton`). For chevron/icon (+ badge) pills — pair with
   * `fullWidth={false}` + `corner="full"`. Pure text variants always keep
   * their intrinsic text height; `compactAxis="none"` removes their visible
   * horizontal inset while hit slop preserves the touch target. */
  compact?: boolean;
  compactAxis?: 'all' | 'horizontal' | 'none';
  /** Equal compact padding override. Pass a registered spacing token. */
  compactInset?: number;
  /** Equal minimum width and height for a compact media action. Use a density token. */
  minimumSize?: number;
};

// Equal inset for compact pills, matching the registered icon-button language.
const COMPACT_INSET = 8;

export function AppButton({
  label,
  variant = 'primary',
  tintedGlass = false,
  size: sizeProp,
  loading,
  iconLeft,
  iconRight,
  labelVariant = 'body',
  labelWeight,
  labelColor,
  labelNumberOfLines,
  labelHidden = false,
  labelEllipsizeMode,
  selected = false,
  orientation = 'horizontal',
  interactionFeedback = 'surface',
  contentAlign = 'center',
  contentJustify = 'center',
  fullWidth: fullWidthProp,
  fillHeight = false,
  corner: cornerProp,
  compact: compactProp,
  compactAxis: compactAxisProp,
  compactInset: compactInsetProp,
  minimumSize,
  disabled,
  hitSlop,
  ...rest
}: Props) {
  const c = useThemeColors();
  const buttonFeedbackInset = useContext(ButtonGroupFeedbackContext);
  const stretchContent = contentJustify !== 'center';
  const iconOpacityFeedback = interactionFeedback === 'iconOpacity';
  const textChrome = variant === 'text' || variant === 'accentText';
  const floating = variant === 'floating';
  const size = sizeProp ?? (floating ? 'sm' : 'md');
  const fullWidth = fullWidthProp ?? (!textChrome && !floating);
  const corner = cornerProp ?? 'full';
  const compact = compactProp ?? false;
  const compactAxis = compactAxisProp ?? 'all';
  const compactInset = compactInsetProp ?? COMPACT_INSET;

  // For framed controls, size controls height/padding. Label hierarchy is
  // explicit through `labelVariant` and its documented uses in DESIGN §8.
  const sizing = uiDensity.button[size];
  const textPressedOpacity = labelVariant === 'amount' ? 0.85 : 0.55;

  const variants: Record<
    Variant,
    { bg: string; text: string; border?: string; pressedOpacity?: number }
  > = {
    primary: {
      bg: c.accent,
      text: c.accentForeground,
    },
    // Secondary actions share the elevated list-row surface in both themes and
    // retain a hairline border so their tappable boundary stays explicit.
    secondary: {
      bg: c.surfaceElevated,
      text: c.text,
      border: c.border,
    },
    overlay: { bg: c.overlayControl, text: c.onOverlay, border: c.overlayControlBorder },
    floating: { bg: 'transparent', text: c.text },
    ghost: {
      bg: 'transparent',
      text: c.textMuted,
    },
    // Pure text chrome (title-bar right slot, sheet shell top action): no fill
    // at rest and no capsule — press feedback is opacity only.
    text: {
      bg: 'transparent',
      text: c.text,
      pressedOpacity: textPressedOpacity,
    },
    accentText: {
      bg: 'transparent',
      text: c.accent,
      pressedOpacity: textPressedOpacity,
    },
    danger: {
      bg: c.dangerSoft,
      text: c.danger,
    },
  };
  const v = variants[variant];
  const largeNumericLabel = labelVariant === 'display' || labelVariant === 'amount';
  const singleLineNumericLabel = labelVariant === 'amount';
  const technicalLabel = labelVariant === 'code';
  const quietChrome = variant === 'ghost' || variant === 'text' || variant === 'accentText';
  const textColor = labelColor ?? (largeNumericLabel ? c.text : v.text);
  const isDisabled = disabled || loading;
  const emphasis = !selected && (variant === 'primary' || variant === 'danger');
  const coloredMaterial = emphasis && usesOpaqueFloatingMaterial();
  const tintedSurface = tintedGlass && emphasis && !coloredMaterial;
  const dimContentOnly = floating || tintedSurface;
  const buttonRadius =
    corner === 'none'
      ? 0
      : corner === 'full'
        ? radius.full
        : corner === 'sm'
          ? radius.sm
          : radius.lg;
  const materialRadius = floating || coloredMaterial ? buttonRadius : undefined;
  const mediaChrome = variant === 'overlay';
  const insetMediaFeedback = mediaChrome && buttonFeedbackInset > 0;
  const showsInteractionOverlay =
    !isDisabled && !iconOpacityFeedback && !textChrome && (!mediaChrome || insetMediaFeedback);
  // Text chrome stays visually equal to its text line. Expand only the hit
  // target, so accessibility does not force a larger layout box.
  const resolvedHitSlop = hitSlop ?? (textChrome ? compactInset : undefined);
  const resolvedMinimumSize = minimumSize ?? (floating ? uiDensity.headerActionSize : undefined);
  const minHeight =
    textChrome || compact ? resolvedMinimumSize : Math.max(sizing.height, resolvedMinimumSize ?? 0);

  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      hitSlop={resolvedHitSlop}
      disabled={isDisabled}
      style={({ pressed }) => ({
        // Pure text chrome stays intrinsic-height. Framed controls use compact
        // insets or their registered control height + side padding.
        ...(textChrome
          ? {
              paddingHorizontal: compact && compactAxis === 'none' ? 0 : compactInset,
              paddingVertical: 0,
            }
          : compact
            ? compactAxis === 'horizontal'
              ? { paddingHorizontal: compactInset, paddingVertical: 0 }
              : compactAxis === 'none'
                ? { padding: 0 }
                : { padding: compactInset }
            : {
                paddingHorizontal: sizing.horizontalPadding,
                paddingVertical: sizing.verticalPadding,
              }),
        ...(minHeight === undefined ? {} : { minHeight }),
        minWidth: resolvedMinimumSize,
        flexGrow: fillHeight ? 1 : undefined,
        backgroundColor: selected
          ? c.accent
          : tintedSurface || (pressed && insetMediaFeedback && showsInteractionOverlay)
            ? 'transparent'
            : mediaChrome && pressed && !isDisabled && !insetMediaFeedback
              ? c.overlayControlActive
              : v.bg,
        borderColor: selected ? 'transparent' : (v.border ?? 'transparent'),
        borderWidth: selected ? 0 : v.border ? 1 : 0,
        borderRadius: buttonRadius,
        overflow: materialRadius === undefined ? 'hidden' : 'visible',
        alignItems: stretchContent ? 'stretch' : 'center',
        justifyContent: contentJustify === 'start' ? 'flex-start' : 'center',
        flexDirection: orientation === 'vertical' ? 'column' : 'row',
        maxWidth: '100%',
        opacity:
          isDisabled && !dimContentOnly
            ? 0.5
            : pressed && !iconOpacityFeedback
              ? (v.pressedOpacity ?? 1)
              : 1,
        alignSelf: fullWidth ? 'stretch' : 'flex-start',
      })}
    >
      {({ pressed }) => (
        <>
          {materialRadius !== undefined ? (
            <FloatingMaterial
              cornerRadius={materialRadius}
              solid={!!isDisabled && !floating}
              fillColor={coloredMaterial ? v.bg : undefined}
              outlineColor={coloredMaterial ? v.text : undefined}
            />
          ) : tintedSurface ? (
            <GlassSurface color={v.bg} tintColor={v.bg} cornerRadius={buttonRadius} />
          ) : null}
          {selected ? (
            <View
              style={{
                position: 'absolute',
                top: uiDensity.selectedControlRingWidth,
                end: uiDensity.selectedControlRingWidth,
                bottom: uiDensity.selectedControlRingWidth,
                start: uiDensity.selectedControlRingWidth,
                backgroundColor: c.accentSoft,
                borderRadius: Math.max(0, buttonRadius - uiDensity.selectedControlRingWidth),
                pointerEvents: 'none',
              }}
            />
          ) : null}
          {pressed && showsInteractionOverlay ? (
            <InteractionOverlay
              borderRadius={buttonFeedbackInset ? buttonRadius : materialRadius}
              inset={buttonFeedbackInset}
              color={insetMediaFeedback ? c.overlayControlActive : undefined}
              restingColor={insetMediaFeedback && !selected ? c.overlayControl : undefined}
            />
          ) : null}
          <View
            // Loading changes opacity and adds the spinner. Keep this native node
            // stable so Fabric never has to reparent the label during that commit.
            collapsable={false}
            style={{
              flexDirection: orientation === 'vertical' ? 'column' : 'row',
              alignItems:
                contentAlign === 'baseline' && orientation === 'horizontal' ? 'baseline' : 'center',
              justifyContent:
                contentJustify === 'between'
                  ? 'space-between'
                  : contentJustify === 'start'
                    ? 'flex-start'
                    : 'center',
              gap: orientation === 'vertical' ? 4 : 8,
              maxWidth: '100%',
              width: stretchContent ? '100%' : undefined,
              alignSelf: stretchContent ? 'stretch' : undefined,
              opacity: loading ? 0 : disabled && dimContentOnly ? 0.5 : 1,
            }}
          >
            {iconLeft ? (
              <View
                style={{
                  flexShrink: 0,
                  maxWidth: '100%',
                  opacity: !isDisabled && pressed && iconOpacityFeedback ? 0.7 : 1,
                }}
              >
                {iconLeft}
              </View>
            ) : null}
            {label != null ? (
              <AppText
                variant={labelVariant}
                weight={
                  labelWeight ??
                  (largeNumericLabel
                    ? 'bold'
                    : technicalLabel
                      ? 'regular'
                      : quietChrome
                        ? // Quiet chrome softens only the default body label to
                          // medium; an explicit labelVariant keeps its natural
                          // weight (e.g. a subtitle interactive title stays
                          // semibold).
                          labelVariant === 'body'
                          ? 'medium'
                          : undefined
                        : 'semibold')
                }
                numberOfLines={labelNumberOfLines ?? (singleLineNumericLabel ? 1 : undefined)}
                ellipsizeMode={labelEllipsizeMode}
                adjustsFontSizeToFit={singleLineNumericLabel}
                minimumFontScale={singleLineNumericLabel ? 0.68 : undefined}
                style={{
                  color: textColor,
                  flexShrink: 1,
                  userSelect: 'none',
                  // Android otherwise adds platform font padding outside the
                  // declared line height, making an intrinsic text action taller.
                  includeFontPadding: textChrome ? false : undefined,
                  opacity: labelHidden ? 0 : 1,
                }}
              >
                {label}
              </AppText>
            ) : null}
            {iconRight ? (
              <View
                style={{
                  flexShrink: 0,
                  opacity: !isDisabled && pressed && iconOpacityFeedback ? 0.7 : 1,
                }}
              >
                {iconRight}
              </View>
            ) : null}
          </View>
          {loading ? (
            <View
              style={[
                StyleSheet.absoluteFill,
                styles.loadingIndicator,
                { opacity: dimContentOnly ? 0.5 : 1, pointerEvents: 'none' },
              ]}
            >
              <ActivityIndicator size="small" color={textColor} />
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loadingIndicator: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});

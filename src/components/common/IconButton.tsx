import { useContext } from 'react';
import {
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
  View,
} from 'react-native';

import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { IS_ELECTRON } from '@/lib/platform';
import { usesOpaqueFloatingMaterial } from '@/theme/floating-material';

import { radius, uiDensity, useThemeColors } from '@/theme';
import { FloatingMaterial, GlassSurface } from './FloatingMaterial';
import { ButtonGroupFeedbackContext, InteractionOverlay } from './InteractionOverlay';

type Variant =
  | 'plain'
  | 'surface'
  | 'inset'
  | 'secondary'
  | 'accent'
  | 'danger'
  | 'dangerSoft'
  | 'warningSoft'
  | 'overlay'
  | 'floating';
type Shape = 'circle' | 'square' | 'rectangle';

type Props = {
  /** Use the render function to follow the button's foreground across states. */
  icon: React.ReactNode | ((color: string) => React.ReactNode);
  onPress?: (e: GestureResponderEvent) => void;
  /** Long-press handler (e.g. composer send → insert a line break when
   * Enter-to-send is on). When set, a press that's held fires this instead. */
  onLongPress?: (e: GestureResponderEvent) => void;
  /** Container size (width = height). Defaults to the platform density token. */
  size?: number;
  /** Rectangular utility handles may retain independent width and height. */
  width?: number;
  height?: number;
  variant?: Variant;
  /** Use the accent fill as a Liquid Glass tint where supported. */
  tintedGlass?: boolean;
  /** Circle for free-floating actions, square for framed controls, rectangle for utility handles. */
  shape?: Shape;
  disabled?: boolean;
  /** Keep the resting appearance during a brief local availability check. */
  keepEnabledAppearance?: boolean;
  /** Specialist opt-out for clickable authored content that must not gain chrome on hover. */
  hoverFeedback?: boolean;
  hitSlop?: PressableProps['hitSlop'];
  /** For positioning (absolute floats) — not for restyling the circle. */
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityState?: PressableProps['accessibilityState'];
};

/**
 * The shared icon-button primitive (DESIGN §8), including rectangular utility handles.
 *
 * - `plain`     transparent, press → interactionOverlay. Inline actions.
 * - `floating` outlined material for standalone toolbar and navigation actions.
 * - `surface`   sits on a surface chip.
 * - `inset`     subtle, borderless fill inside a shared panel.
 * - `secondary` the one and only secondary icon action (profile action rows):
 *               the elevated list-row surface plus a hairline border. Matches
 *               AppButton `secondary`, so icon and text buttons read as one set.
 * - `accent`    filled accent (primary icon action, e.g. send). Tinted glass
 *               retains its paired glyph colour. Other disabled fills use surfaceMuted.
 * - `danger`    filled danger (destructive icon action); pair with a background-
 *               coloured glyph so the action reads as one solid control.
 * - `dangerSoft` quiet destructive action: a soft danger fill with a danger glyph.
 * - `warningSoft` recoverable status action with a soft warning fill.
 * - `overlay`   outlined neutral fill over media, lightened on hover/press
 *               for visible feedback and legible white glyphs on any image.
 *
 * On Electron every variant shows pointer hover feedback through the same
 * overlay used for press.
 */
export function IconButton({
  icon,
  onPress,
  onLongPress,
  size = uiDensity.iconButtonSize,
  width = size,
  height = size,
  variant = 'plain',
  tintedGlass = false,
  shape = 'circle',
  disabled,
  keepEnabledAppearance = false,
  hoverFeedback = true,
  hitSlop,
  style,
  accessibilityLabel,
  accessibilityState,
}: Props) {
  const c = useThemeColors();
  const buttonFeedbackInset = useContext(ButtonGroupFeedbackContext);
  const floating = variant === 'floating';
  const insetMediaFeedback = variant === 'overlay' && buttonFeedbackInset > 0;
  const cornerRadius = shape === 'rectangle' ? 0 : shape === 'square' ? radius.lg : size / 2;
  const coloredOutlines: Partial<Record<Variant, string>> = {
    accent: c.accentForeground,
    danger: c.background,
    dangerSoft: c.danger,
    warningSoft: c.warning,
  };
  const opaqueMaterial = usesOpaqueFloatingMaterial();
  const outlineColor = opaqueMaterial ? coloredOutlines[variant] : undefined;
  const visuallyDisabled = disabled && !keepEnabledAppearance;
  const tintedSurface = tintedGlass && variant === 'accent' && !opaqueMaterial;
  const materialRadius =
    floating || tintedSurface || outlineColor !== undefined ? cornerRadius : undefined;

  function bg(pressed: boolean): string {
    switch (variant) {
      case 'surface':
        return c.surface;
      case 'inset':
        return c.insetFill;
      case 'secondary':
        return c.surfaceElevated;
      case 'accent':
        if (visuallyDisabled) return c.surfaceMuted;
        return c.accent;
      case 'danger':
        return c.danger;
      case 'dangerSoft':
        return c.dangerSoft;
      case 'warningSoft':
        return c.warningSoft;
      case 'overlay':
        return pressed ? c.overlayControlActive : c.overlayControl;
      case 'plain':
      default:
        return 'transparent';
    }
  }

  // `secondary` matches AppButton secondary: its elevated surface always
  // carries a 1px border hairline.
  const borderColor =
    variant === 'overlay' ? c.overlayControlBorder : variant === 'secondary' ? c.border : undefined;

  const foreground =
    variant === 'accent' && visuallyDisabled && !tintedSurface
      ? c.textMuted
      : (coloredOutlines[variant] ?? (variant === 'overlay' ? c.onOverlay : c.text));
  const glyph = typeof icon === 'function' ? icon(foreground) : icon;
  const dimIconOnly = visuallyDisabled && (tintedSurface || (floating && !opaqueMaterial));
  const dim = visuallyDisabled && !dimIconOnly && variant !== 'accent' && variant !== 'danger';

  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      hoverFeedback={hoverFeedback}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      aria-pressed={IS_ELECTRON ? accessibilityState?.selected : undefined}
      style={({ pressed }) => [
        {
          width,
          height,
          borderRadius: cornerRadius,
          borderWidth: borderColor ? 1 : 0,
          borderColor,
          overflow: materialRadius === undefined ? 'hidden' : 'visible',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor:
            tintedSurface || (!disabled && pressed && insetMediaFeedback)
              ? 'transparent'
              : bg(!disabled && pressed),
          opacity: dim ? 0.5 : 1,
        },
        style,
      ]}
    >
      {({ pressed }) => (
        <>
          {tintedSurface ? (
            <GlassSurface color={c.accent} tintColor={c.accent} cornerRadius={cornerRadius} />
          ) : materialRadius !== undefined ? (
            <FloatingMaterial
              cornerRadius={materialRadius}
              solid={visuallyDisabled && !dimIconOnly}
              fillColor={outlineColor === undefined ? undefined : bg(false)}
              outlineColor={outlineColor}
            />
          ) : null}
          {!disabled && pressed && (variant !== 'overlay' || insetMediaFeedback) ? (
            <InteractionOverlay
              borderRadius={buttonFeedbackInset ? cornerRadius : materialRadius}
              inset={buttonFeedbackInset}
              color={insetMediaFeedback ? c.overlayControlActive : undefined}
              restingColor={insetMediaFeedback ? c.overlayControl : undefined}
            />
          ) : null}
          {materialRadius === undefined ? (
            glyph
          ) : (
            // Keep SVG glyphs above the absolutely positioned surface on web.
            <View style={{ zIndex: 1, pointerEvents: 'none', opacity: dimIconOnly ? 0.5 : 1 }}>
              {glyph}
            </View>
          )}
        </>
      )}
    </Pressable>
  );
}

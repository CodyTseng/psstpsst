import { processColor, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { MATERIAL_TONES } from '@/theme/palette';
import { IS_ANDROID } from '@/lib/platform';
import { usesOpaqueFloatingMaterial } from '@/theme/floating-material';
import { radius, useEffectiveColorScheme, useThemeColors } from '@/theme';

export type FloatingMaterialProps = {
  style?: StyleProp<ViewStyle>;
  cornerRadius?: number;
  solid?: boolean;
  /** Semantic fill for colored controls. */
  fillColor?: string;
  outlineColor?: string;
};

export type GlassSurfaceProps = Omit<FloatingMaterialProps, 'solid'> & {
  color: string;
  borderColor?: string;
  tintColor?: string;
};

function quietOutline(color: string | undefined) {
  const value = processColor(color);
  if (typeof value !== 'number') return undefined;
  const red = (value >>> 16) & 255;
  const green = (value >>> 8) & 255;
  const blue = value & 255;
  return `rgba(${red},${green},${blue},0.085)`;
}

export function GlassSurface({ color, borderColor, cornerRadius, style }: GlassSurfaceProps) {
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor: color,
          borderRadius: cornerRadius,
          borderColor,
          borderWidth: borderColor ? StyleSheet.hairlineWidth : 0,
          pointerEvents: 'none',
        },
        style,
      ]}
    />
  );
}

export function FloatingMaterial({
  style,
  cornerRadius = radius.full,
  solid = false,
  fillColor,
  outlineColor,
}: FloatingMaterialProps) {
  const scheme = useEffectiveColorScheme();
  const c = useThemeColors();
  const appearance = c.materialColorScheme ?? scheme;
  const tone = MATERIAL_TONES[appearance];
  const neutral = !solid && fillColor === undefined && usesOpaqueFloatingMaterial();
  const backgroundColor = neutral ? tone.fill : (fillColor ?? c.surfaceElevated);
  const borderColor = solid
    ? c.border
    : neutral
      ? tone.border
      : (quietOutline(outlineColor) ?? c.border);
  const borderWidth = IS_ANDROID && !solid ? 1 : StyleSheet.hairlineWidth;

  return (
    <View
      style={[
        styles.material,
        { borderRadius: cornerRadius, backgroundColor, borderWidth, borderColor },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  material: {
    ...StyleSheet.absoluteFill,
    pointerEvents: 'none',
  },
});

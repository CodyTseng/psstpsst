import { useId, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { IS_ANDROID, IS_ELECTRON } from '@/lib/platform';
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

const FLOATING_OUTLINE_WIDTH = 0.75;
const MATERIAL_TONES = {
  light: {
    fill: '#FAFAFB',
    edgeTop: '#FFFFFF', edgeTopOpacity: 0.74, edgeBottom: '#161619', edgeBottomOpacity: 0.10,
  },
  dark: {
    fill: '#202022',
    edgeTop: '#FFFFFF', edgeTopOpacity: 0.095, edgeBottom: '#FFFFFF', edgeBottomOpacity: 0.035,
  },
} as const;

export function useFloatingMaterialBackdropColor() {
  const scheme = useEffectiveColorScheme();
  const c = useThemeColors();
  return IS_ELECTRON || IS_ANDROID
    ? MATERIAL_TONES[c.materialColorScheme ?? scheme].fill
    : c.surfaceElevated;
}

export function GlassSurface({ color, borderColor, cornerRadius, style }: GlassSurfaceProps) {
  return <View style={[StyleSheet.absoluteFill, {
    backgroundColor: color,
    borderRadius: cornerRadius,
    borderColor,
    borderWidth: borderColor ? StyleSheet.hairlineWidth : 0,
    pointerEvents: 'none',
  }, style]} />;
}

export function FloatingMaterial({
  style, cornerRadius = radius.full, solid = false, fillColor, outlineColor,
}: FloatingMaterialProps) {
  const scheme = useEffectiveColorScheme();
  const c = useThemeColors();
  const appearance = c.materialColorScheme ?? scheme;
  const tone = MATERIAL_TONES[appearance];
  const neutral = !solid && fillColor === undefined && (IS_ELECTRON || IS_ANDROID);
  const backgroundColor = neutral ? tone.fill : fillColor ?? c.surfaceElevated;
  const lineColor = outlineColor ?? c.text;
  const outlineStops = neutral
    ? [[0, tone.edgeTop, tone.edgeTopOpacity], [100, tone.edgeBottom, tone.edgeBottomOpacity]] as const
    : [[0, lineColor, 0.12], [60, lineColor, 0.085], [100, lineColor, 0.055]] as const;
  const stroke = `floating-outline-${useId().replace(/:/g, '')}`;
  const [size, setSize] = useState({ width: 0, height: 0 });
  const hairline = StyleSheet.hairlineWidth;
  const outlineWidth = IS_ANDROID || IS_ELECTRON ? FLOATING_OUTLINE_WIDTH : 1;
  const outlineInset = outlineWidth / 2;
  const hasOutline = size.width > outlineWidth && size.height > outlineWidth;
  const materialRadius = hasOutline ? Math.min(cornerRadius, size.width / 2, size.height / 2) : cornerRadius;
  const outlineRadius = Math.max(0, materialRadius - outlineInset);

  return (
    <View
      onLayout={solid ? undefined : ({ nativeEvent: { layout } }) => {
        const { width, height } = layout;
        setSize((previous) => previous.width === width && previous.height === height ? previous : { width, height });
      }}
      style={[
        styles.material,
        { borderRadius: materialRadius, backgroundColor },
        solid || (!hasOutline && !neutral) ? { borderWidth: hairline, borderColor: c.border } : null,
        style,
      ]}
    >
      {!solid && hasOutline ? (
        <Svg width="100%" height="100%" viewBox={`0 0 ${size.width} ${size.height}`} style={StyleSheet.absoluteFill}>
          <Defs>
            <LinearGradient id={stroke} x1="0%" y1="0%" x2="0%" y2="100%">
              {outlineStops.map(([offset, color, opacity]) => (
                <Stop key={offset} offset={`${offset}%`} stopColor={color} stopOpacity={opacity} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect x={outlineInset} y={outlineInset} width={size.width - outlineWidth} height={size.height - outlineWidth}
            rx={outlineRadius} ry={outlineRadius} fill="none" stroke={`url(#${stroke})`} strokeWidth={outlineWidth} />
        </Svg>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  material: {
    ...StyleSheet.absoluteFill,
    pointerEvents: 'none',
  },
});

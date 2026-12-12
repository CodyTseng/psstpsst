import { useId } from 'react';
import { PixelRatio, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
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
  const gradient = `floating-outline-${useId().replace(/:/g, '')}`;
  // Whole physical pixels keep opposing edges even when Android rounds layout.
  const outlineWidth = IS_ANDROID
    ? PixelRatio.roundToNearestPixel(FLOATING_OUTLINE_WIDTH)
    : IS_ELECTRON ? FLOATING_OUTLINE_WIDTH : 1;

  return (
    <View
      style={[
        styles.material,
        { borderRadius: cornerRadius, backgroundColor },
        solid ? { borderWidth: StyleSheet.hairlineWidth, borderColor: c.border } : styles.clipOutline,
        style,
      ]}
    >
      {!solid ? (
        <>
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
            <Defs>
              <LinearGradient id={gradient} x1="0%" y1="0%" x2="0%" y2="100%">
                {outlineStops.map(([offset, color, opacity]) => (
                  <Stop key={offset} offset={`${offset}%`} stopColor={color} stopOpacity={opacity} />
                ))}
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${gradient})`} />
          </Svg>
          {/* The opaque inset exposes only the edge. Layout sizes both rounded
              surfaces together, so the gradient is visible on the first frame. */}
          <View style={{
            position: 'absolute',
            top: outlineWidth,
            right: outlineWidth,
            bottom: outlineWidth,
            left: outlineWidth,
            borderRadius: Math.max(0, cornerRadius - outlineWidth),
            backgroundColor,
          }} />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  material: {
    ...StyleSheet.absoluteFill,
    pointerEvents: 'none',
  },
  clipOutline: {
    overflow: 'hidden',
  },
});

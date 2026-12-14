import { GlassView, type GlassViewProps } from 'expo-glass-effect';
import { StyleSheet } from 'react-native';

import { radius, useEffectiveColorScheme, useThemeColors } from '@/theme';

import {
  FloatingMaterial as OpaqueMaterial,
  GlassSurface as OpaqueSurface,
  type FloatingMaterialProps,
  type GlassSurfaceProps,
} from './FloatingMaterialFallback';
import { useNativeGlass } from './useNativeGlass';

export function FloatingMaterial(props: FloatingMaterialProps) {
  const { style, cornerRadius = radius.full, solid = false } = props;
  const nativeGlass = useNativeGlass();
  return solid || !nativeGlass ? (
    <OpaqueMaterial {...props} solid />
  ) : (
    <NativeGlass style={[{ borderRadius: cornerRadius }, style]} />
  );
}

export function GlassSurface(props: GlassSurfaceProps) {
  const nativeGlass = useNativeGlass();
  return nativeGlass ? (
    <NativeGlass
      tintColor={props.tintColor}
      style={[{ borderRadius: props.cornerRadius }, props.style]}
    />
  ) : (
    <OpaqueSurface {...props} />
  );
}

function NativeGlass({ style, tintColor }: Pick<GlassViewProps, 'style' | 'tintColor'>) {
  const scheme = useEffectiveColorScheme();
  const { materialColorScheme } = useThemeColors();
  return (
    <GlassView
      colorScheme={materialColorScheme ?? scheme}
      glassEffectStyle="regular"
      tintColor={tintColor}
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, style]}
    />
  );
}

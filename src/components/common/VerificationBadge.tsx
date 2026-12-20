import { VerifiedCheck } from '@solar-icons/react-native/category/money/Bold/VerifiedCheck';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { useThemeColors } from '@/theme';

export function VerificationBadge({ size, style, ...props }: ViewProps & { size: number }) {
  const c = useThemeColors();
  // Cover the check cutout without extending past the Solar badge contour.
  const backingSize = size / 2;
  return (
    <View
      {...props}
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <View
        style={{ width: backingSize, height: backingSize, backgroundColor: c.accentForeground }}
      />
      <VerifiedCheck size={size} color={c.accent} style={StyleSheet.absoluteFill} />
    </View>
  );
}

import type { ReactNode } from 'react';
import { View } from 'react-native';

import { FloatingMaterial } from '@/components/common/FloatingMaterial';

// The surrounding full-page press target owns the gesture and accessibility label.
export function MediaActionSurface({
  children,
  size = 56,
}: {
  children: ReactNode;
  size?: number;
}) {
  return (
    <View
      pointerEvents="none"
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      <FloatingMaterial cornerRadius={size / 2} />
      {children}
    </View>
  );
}

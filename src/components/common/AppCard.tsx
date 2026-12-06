import { forwardRef } from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { radius, uiDensity, useThemeColors } from '@/theme';

type Props = ViewProps & {
  variant?: 'plain' | 'muted';
  bordered?: boolean;
};

export const AppCard = forwardRef<View, Props>(function AppCard(
  { variant = 'plain', bordered = false, style, ...rest },
  ref,
) {
  const c = useThemeColors();

  return (
    <View
      {...rest}
      ref={ref}
      style={[
        {
          borderRadius: radius.xl,
          padding: uiDensity.cardPadding,
          backgroundColor: variant === 'muted' ? c.surfaceMuted : c.surface,
        },
        bordered && { borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
        style,
      ]}
    />
  );
});

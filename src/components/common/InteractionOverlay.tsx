import { createContext } from 'react';
import { StyleSheet, View } from 'react-native';

import { IS_ANDROID, IS_ELECTRON } from '@/lib/platform';
import { spacing, useThemeColors } from '@/theme';

export const ButtonGroupFeedbackContext = createContext(0);
export const groupedButtonFeedbackInset = IS_ANDROID || IS_ELECTRON ? spacing.xs / 2 : 0;

/** Shared hover/pressed layer below the control contents. */
export function InteractionOverlay({
  borderRadius = 0,
  inset = 0,
  color,
  restingColor,
}: {
  borderRadius?: number;
  inset?: number;
  color?: string;
  restingColor?: string;
}) {
  const c = useThemeColors();
  return (
    <>
      {restingColor !== undefined ? (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              borderWidth: inset,
              borderRadius,
              borderColor: restingColor,
              pointerEvents: 'none',
            },
          ]}
        />
      ) : null}
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            top: inset,
            right: inset,
            bottom: inset,
            left: inset,
            backgroundColor: color ?? c.interactionOverlay,
            borderRadius: Math.max(0, borderRadius - inset),
            pointerEvents: 'none',
          },
        ]}
      />
    </>
  );
}

import { Notebook } from '@solar-icons/react-native/category/notes/Linear/Notebook';
import { View } from 'react-native';

import { useThemeColors } from '@/theme';

/** A stable visual identity for the private self conversation. */
export function NoteToSelfAvatar({ size }: { size: number }) {
  const c = useThemeColors();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.accent,
      }}
    >
      <Notebook size={Math.round(size * 0.58)} color={c.accentForeground} />
    </View>
  );
}

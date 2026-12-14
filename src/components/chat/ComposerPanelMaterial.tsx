import { StyleSheet, View } from 'react-native';

import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { IS_ANDROID, IS_IOS } from '@/lib/platform';
import { sheetCornerRadius } from '@/theme';

const topRadius = IS_IOS || IS_ANDROID ? sheetCornerRadius : 0;
export const composerPanelCorners = {
  borderTopLeftRadius: topRadius,
  borderTopRightRadius: topRadius,
};

/** Both keyboard replacements share this surface while the content switches. */
export function ComposerPanelMaterial({ colorScheme }: { colorScheme: 'light' | 'dark' }) {
  return (
    <>
      <FloatingMaterial
        cornerRadius={0}
        style={[composerPanelCorners, IS_ANDROID && { borderWidth: 0 }]}
      />
      {/* The light iOS keyboard uses a slightly grayer surface than regular glass. */}
      {IS_IOS && colorScheme === 'light' ? (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.09)' }]}
        />
      ) : null}
    </>
  );
}

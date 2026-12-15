import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { IS_ANDROID, IS_MOBILE } from '@/lib/platform';
import { sheetCornerRadius } from '@/theme';

const topRadius = IS_MOBILE ? sheetCornerRadius : 0;
export const composerPanelCorners = {
  borderTopLeftRadius: topRadius,
  borderTopRightRadius: topRadius,
};

/** Both keyboard replacements share this surface while the content switches. */
export function ComposerPanelMaterial() {
  return (
    <FloatingMaterial
      cornerRadius={0}
      style={[composerPanelCorners, IS_ANDROID && { borderWidth: 0 }]}
    />
  );
}

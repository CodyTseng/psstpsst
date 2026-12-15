import { Share } from '@solar-icons/react-native/category/ui/Linear/Share';
import { useTranslation } from 'react-i18next';

import { iconSize, uiDensity, useThemeColors } from '@/theme';
import { FloatingIconButton } from './FloatingIconButton';

export function QrShareButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const c = useThemeColors();
  return (
    <FloatingIconButton
      size={uiDensity.inputHeight}
      icon={<Share size={iconSize.inline} color={c.text} />}
      accessibilityLabel={t('profile.qr_share')}
      onPress={onPress}
    />
  );
}

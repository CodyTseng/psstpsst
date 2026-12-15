import { Scanner } from '@solar-icons/react-native/category/security/Linear/Scanner';
import { useTranslation } from 'react-i18next';

import { iconSize, uiDensity, useThemeColors } from '@/theme';
import { FloatingIconButton } from './FloatingIconButton';

type Props = {
  variant?: 'floating' | 'plain';
  onPress: () => void;
};

/** The gallery can preview both scan controls without mounting a camera. */
export function QrScanTrigger({ variant = 'floating', onPress }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const grouped = variant === 'plain';
  return (
    <FloatingIconButton
      variant={variant}
      size={grouped ? uiDensity.headerActionSize : uiDensity.inputHeight}
      icon={
        <Scanner
          size={grouped ? uiDensity.headerActionIconSize : iconSize.control}
          color={c.text}
        />
      }
      accessibilityLabel={t('scan.title')}
      onPress={onPress}
    />
  );
}

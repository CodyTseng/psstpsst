import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/common/IconButton';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { uiDensity, useThemeColors } from '@/theme';
import { iconStrokeWidth } from '@/theme/icons';

export const APPLICATION_NAVIGATION_WIDTH = uiDensity.headerActionSize;

export function ApplicationNavigation({
  enabled,
  variant = 'secondary',
  onBack,
}: {
  enabled: boolean;
  variant?: 'secondary' | 'plain';
  onBack(): void;
}) {
  const { t } = useTranslation(),
    c = useThemeColors(),
    direction = useDirectionalIconStyle();
  return (
    <IconButton
      variant={variant}
      size={uiDensity.headerActionSize}
      accessibilityLabel={t('common.back')}
      disabled={!enabled}
      onPress={onBack}
      icon={
        <ChevronLeft
          size={uiDensity.headerActionIconSize}
          strokeWidth={iconStrokeWidth.default}
          color={enabled ? c.text : c.textMuted}
          style={direction}
        />
      }
    />
  );
}

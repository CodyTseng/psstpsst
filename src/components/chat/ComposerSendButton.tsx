import { Plain3 as Send } from '@solar-icons/react-native/category/messages/Linear/Plain3';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';

import { IconButton } from '@/components/common/IconButton';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { uiDensity, useThemeColors } from '@/theme';

type Props = Pick<ComponentProps<typeof IconButton>, 'disabled' | 'onPress' | 'onLongPress'>;

export function ComposerSendButton({ disabled, onPress, onLongPress }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const direction = useDirectionalIconStyle();

  return (
    <IconButton
      variant="accent"
      tintedGlass
      size={uiDensity.composerActionSize}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      icon={<Send size={18} color={disabled ? c.textMuted : c.accentForeground} style={direction} />}
      accessibilityLabel={t('attach.send')}
    />
  );
}

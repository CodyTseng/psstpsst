import { Plain3 as Send } from '@solar-icons/react-native/category/messages/Linear/Plain3';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { IconButton } from '@/components/common/IconButton';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { uiDensity, useThemeColors } from '@/theme';

type Props = Pick<ComponentProps<typeof IconButton>, 'disabled' | 'onPress' | 'onLongPress'> & {
  wrapIcon?: (icon: ReactNode) => ReactNode;
};

export function ComposerSendButton({ disabled, onPress, onLongPress, wrapIcon }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const direction = useDirectionalIconStyle();
  const icon = <Send size={18} color={disabled ? c.textMuted : c.accentForeground} style={direction} />;

  return (
    <IconButton
      variant="accent"
      tintedGlass
      size={uiDensity.composerActionSize}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      icon={wrapIcon ? wrapIcon(icon) : icon}
      accessibilityLabel={t('attach.send')}
    />
  );
}

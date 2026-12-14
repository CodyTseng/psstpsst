import { Plain3 as Send } from '@solar-icons/react-native/category/messages/Linear/Plain3';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { IconButton } from '@/components/common/IconButton';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { uiDensity } from '@/theme';

type Props = Pick<
  ComponentProps<typeof IconButton>,
  'disabled' | 'keepEnabledAppearance' | 'onPress' | 'onLongPress'
> & {
  wrapIcon?: (icon: ReactNode) => ReactNode;
};

export function ComposerSendButton({
  disabled,
  keepEnabledAppearance,
  onPress,
  onLongPress,
  wrapIcon,
}: Props) {
  const { t } = useTranslation();
  const direction = useDirectionalIconStyle();

  return (
    <IconButton
      variant="accent"
      tintedGlass
      size={uiDensity.composerActionSize}
      disabled={disabled}
      keepEnabledAppearance={keepEnabledAppearance}
      onPress={onPress}
      onLongPress={onLongPress}
      icon={(color) => {
        const icon = <Send size={18} color={color} style={direction} />;
        return wrapIcon ? wrapIcon(icon) : icon;
      }}
      accessibilityLabel={t('attach.send')}
    />
  );
}

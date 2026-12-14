import type { ComponentProps } from 'react';
import Search from 'lucide-react-native/icons/search';
import { useTranslation } from 'react-i18next';

import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { uiDensity, useThemeColors } from '@/theme';

type Props = Pick<ComponentProps<typeof FloatingIconButton>, 'onPress' | 'variant'> & {
  label?: string;
};

export function HeaderSearchButton({ onPress, label, variant }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  return (
    <FloatingIconButton
      size={uiDensity.headerActionSize}
      variant={variant}
      icon={<Search size={uiDensity.headerActionIconSize} color={c.text} />}
      accessibilityLabel={label ?? t('search.placeholder')}
      onPress={onPress}
    />
  );
}

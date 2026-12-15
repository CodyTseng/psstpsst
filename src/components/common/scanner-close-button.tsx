import X from 'lucide-react-native/icons/x';
import { useTranslation } from 'react-i18next';
import { MediaOverlayRail, useMediaOverlayLayout } from './MediaOverlayRail';

import { IconButton } from '@/components/common/IconButton';
import { SystemRail, useSystemRail } from '@/components/navigation/SystemRail';
import { insetIconViewBox } from '@/theme/icons';
import { spacing, uiDensity, useThemeColors } from '@/theme';

export function ScannerCloseButton({
  onClose,
  inPage = false,
}: {
  onClose: () => void;
  inPage?: boolean;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const { rail: bar, top, side } = useMediaOverlayLayout();
  const rail = useSystemRail();
  if (inPage && rail) return <SystemRail onClose={onClose} />;

  const close = (
    <IconButton
      variant="floating"
      size={bar ? spacing['3xl'] : uiDensity.headerActionSize}
      onPress={onClose}
      hitSlop={spacing.sm}
      style={
        bar
          ? undefined
          : { position: 'absolute', start: spacing.lg + (inPage ? 0 : side), top: top + spacing.sm }
      }
      icon={<X {...insetIconViewBox(18)} size={uiDensity.headerActionIconSize} color={c.text} />}
      accessibilityLabel={t('common.close')}
    />
  );
  return bar ? <MediaOverlayRail rail={bar}>{close}</MediaOverlayRail> : close;
}

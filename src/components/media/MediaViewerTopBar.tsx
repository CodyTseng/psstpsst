import { DownloadMinimalistic as Download } from '@solar-icons/react-native/category/arrows-action/Linear/DownloadMinimalistic';
import X from 'lucide-react-native/icons/x';
import Minus from 'lucide-react-native/icons/minus';
import Plus from 'lucide-react-native/icons/plus';
import { useContext, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { HeaderCorner, usePageGutter } from '@/hooks/use-header-top-inset';
import { MediaOverlayRail, useMediaOverlayLayout } from '@/components/common/MediaOverlayRail';
import Animated from 'react-native-reanimated';

import { IconButton } from '@/components/common/IconButton';
import { IMAGE_MAX_SCALE, type ZoomableImageHandle } from '@/components/common/ZoomableImage';
import { IS_ELECTRON } from '@/lib/platform';
import { insetIconViewBox, iconStrokeWidth } from '@/theme/icons';
import { spacing, uiDensity, useThemeColors } from '@/theme';
import { SystemRail, useSystemRail, type RailItem } from '@/components/navigation/SystemRail';
import { mediaChromeLayout, useMediaControlsVisible } from './MediaChrome';
import { AnimatedMediaChromeView } from './MediaChromeView';

type ExtraAction = {
  symbol: 'GalleryWide' | 'ChatRound';
  accessibilityLabel: string;
  icon: ReactNode;
  onPress: () => void;
};

type Props = {
  disabled?: boolean;
  inModal?: boolean;
  extraAction?: ExtraAction;
  imageZoom?: ZoomableImageHandle & { scale: number };
  onClose: () => void;
  onSave: () => void;
};

/** Shared lightbox chrome: close at start, optional context action and save at end. */
export function MediaViewerTopBar({
  disabled,
  extraAction,
  imageZoom,
  onClose,
  onSave,
  inModal,
}: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const { rail: bar, top, side } = useMediaOverlayLayout();
  const corner = useContext(HeaderCorner);
  const margin = usePageGutter();
  const rail = useSystemRail();
  const visible = useMediaControlsVisible();
  if (rail && !inModal) {
    if (!visible) return null;
    const items: RailItem[] = [];
    if (extraAction) {
      items.push({
        label: extraAction.accessibilityLabel,
        symbol: extraAction.symbol,
        onPress: extraAction.onPress,
      });
    }
    items.push({
      label: t('attach.save'),
      symbol: 'DownloadMinimalistic',
      onPress: onSave,
      disabled,
    });
    return <SystemRail onClose={onClose} items={items} />;
  }

  const size = bar ? spacing['3xl'] : uiDensity.headerActionSize;
  const actions = (
    <>
      <IconButton
        variant="floating"
        size={size}
        onPress={onClose}
        hitSlop={spacing.sm}
        icon={<X {...insetIconViewBox(18)} size={uiDensity.headerActionIconSize} color={c.text} />}
        accessibilityLabel={t('common.close')}
      />
      <Animated.View
        layout={mediaChromeLayout}
        style={{ flexDirection: bar ? 'column' : 'row', alignItems: 'center', gap: spacing.md }}
      >
        {IS_ELECTRON && imageZoom ? (
          <>
            <IconButton
              variant="floating"
              size={size}
              onPress={imageZoom.zoomOut}
              disabled={imageZoom.scale <= 1}
              hitSlop={spacing.sm}
              icon={
                <Minus
                  strokeWidth={iconStrokeWidth.default}
                  size={uiDensity.headerActionIconSize}
                  color={c.text}
                />
              }
              accessibilityLabel={t('emoji.zoom_out')}
            />
            <IconButton
              variant="floating"
              size={size}
              onPress={imageZoom.zoomIn}
              disabled={imageZoom.scale === 0 || imageZoom.scale >= IMAGE_MAX_SCALE}
              hitSlop={spacing.sm}
              icon={
                <Plus
                  strokeWidth={iconStrokeWidth.default}
                  size={uiDensity.headerActionIconSize}
                  color={c.text}
                />
              }
              accessibilityLabel={t('emoji.zoom_in')}
            />
          </>
        ) : null}
        {extraAction ? (
          <IconButton
            variant="floating"
            size={size}
            onPress={extraAction.onPress}
            hitSlop={spacing.sm}
            icon={extraAction.icon}
            accessibilityLabel={extraAction.accessibilityLabel}
          />
        ) : null}
        <IconButton
          variant="floating"
          size={size}
          onPress={onSave}
          disabled={disabled}
          hitSlop={spacing.sm}
          icon={<Download size={uiDensity.headerActionIconSize} color={c.text} />}
          accessibilityLabel={t('attach.save')}
        />
      </Animated.View>
    </>
  );
  if (bar) return <MediaOverlayRail rail={bar}>{actions}</MediaOverlayRail>;
  return (
    <AnimatedMediaChromeView
      layout={mediaChromeLayout}
      style={{
        position: 'absolute',
        top: corner.height ? margin : top + spacing.sm,
        start: corner.start,
        end: corner.end,
        paddingHorizontal: margin + side,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      {actions}
    </AnimatedMediaChromeView>
  );
}

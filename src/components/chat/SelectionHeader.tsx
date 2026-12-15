import { useTranslation } from 'react-i18next';

import { AppButton } from '@/components/common/AppButton';
import { ScreenHeader } from '@/components/common/ScreenHeader';

import { useWallpaperTextShadow } from './use-wallpaper-text-shadow';

type Props = {
  overWallpaper?: boolean;
  count: number;
  onCancel: () => void;
};

/**
 * Header shown while the chat is in selection mode (forwarding): a left "Cancel"
 * and a centered "N selected", at the same platform height as `ChatHeader` so the
 * swap doesn't shift the list.
 */
export function SelectionHeader({ count, onCancel, overWallpaper }: Props) {
  const { t } = useTranslation();
  const titleStyle = useWallpaperTextShadow(overWallpaper);
  return (
    <ScreenHeader
      back={false}
      railClose={onCancel}
      titleStyle={titleStyle}
      title={t('chat.selected_count', { count })}
      left={
        <AppButton
          variant="floating"
          label={t('common.cancel')}
          labelNumberOfLines={1}
          onPress={onCancel}
        />
      }
    />
  );
}

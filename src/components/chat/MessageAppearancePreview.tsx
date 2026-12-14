import { formatTime } from '@/lib/time';
import { useDateTimePreferences } from '@/stores/date-time.store';
import Check from 'lucide-react-native/icons/check';
import { useState, type ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';

import { AppText } from '@/components/common/AppText';
import { radius, spacing } from '@/theme';
import { iconStrokeWidth } from '@/theme/icons';
import { messageMetadataTypography } from '@/theme/typography';
import type { ThemeColors } from '@/theme/palette';

import {
  BUBBLE_PADDING_HORIZONTAL,
  BUBBLE_PADDING_VERTICAL,
  MESSAGE_DELIVERY_ICON_SIZE,
  MESSAGE_META_GAP,
} from './bubble-layout';

type Props = {
  message?: string;
  incoming?: boolean;
  colors: Pick<ThemeColors, 'accentForeground' | 'accentForegroundMuted'>;
  backgroundStyle: ComponentProps<typeof Animated.View>['style'];
};

/** Preview unsaved choices using the same geometry and metadata as sent messages. */
export function MessageAppearancePreview({ colors, backgroundStyle, message, incoming }: Props) {
  const { t } = useTranslation();
  const dateTimeFormatPreferences = useDateTimePreferences();
  const [previewTimestamp] = useState(() => Math.floor(Date.now() / 1000));
  const time = formatTime(previewTimestamp, undefined, dateTimeFormatPreferences);
  return (
    <View testID="message-appearance-preview">
      <Animated.View
        style={[
          {
            alignSelf: incoming ? 'flex-start' : 'flex-end',
            maxWidth: '100%',
            borderRadius: radius.lg,
            flexDirection: 'row',
            alignItems: 'flex-end',
            paddingHorizontal: BUBBLE_PADDING_HORIZONTAL,
            paddingVertical: BUBBLE_PADDING_VERTICAL,
            gap: spacing.xs,
          },
          backgroundStyle,
        ]}
      >
        <AppText
          variant="message"
          numberOfLines={1}
          style={{
            color: colors.accentForeground,
            flexShrink: 1,
            includeFontPadding: false,
            textAlignVertical: 'center',
          }}
        >
          {message ?? t('appearance.messagePreview')}
        </AppText>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            flexShrink: 0,
            gap: MESSAGE_META_GAP,
          }}
        >
          <AppText
            variant="caption"
            weight="regular"
            style={{
              color: colors.accentForegroundMuted,
              ...messageMetadataTypography,
              includeFontPadding: false,
              textAlignVertical: 'center',
            }}
          >
            {time}
          </AppText>
          {!incoming && (
            <Check
              strokeWidth={iconStrokeWidth.compact}
              size={MESSAGE_DELIVERY_ICON_SIZE}
              color={colors.accentForegroundMuted}
            />
          )}
        </View>
      </Animated.View>
    </View>
  );
}

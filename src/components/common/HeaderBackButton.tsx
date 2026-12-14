import ChevronLeft from 'lucide-react-native/icons/chevron-left';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useDirectionalIconStyle } from '@/i18n/direction';
import { formatBadgeCount } from '@/lib/badge-count';
import { spacing, uiDensity, useThemeColors } from '@/theme';
import { insetIconViewBox } from '@/theme/icons';

import { AppButton } from './AppButton';
import { AppText } from './AppText';

export function HeaderBackButton({
  onBack,
  overMedia = false,
  unreadCount = 0,
}: {
  onBack: () => void;
  overMedia?: boolean;
  unreadCount?: number;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const direction = useDirectionalIconStyle();
  const hasUnread = unreadCount > 0;
  const foreground = overMedia ? c.onOverlay : c.text;

  return (
    // The content-width button aligns itself to start. Keep that alignment
    // inside a column so the surrounding header row can center the control.
    <View>
      <AppButton
        variant={overMedia ? 'overlay' : 'floating'}
        fullWidth={false}
        corner="full"
        compact
        compactInset={spacing.xs}
        minimumSize={uiDensity.headerActionSize}
        onPress={onBack}
        accessibilityLabel={t('common.back')}
        accessibilityValue={
          hasUnread ? { text: `${t('chat.unread_divider')}: ${unreadCount}` } : undefined
        }
        iconLeft={
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.xs,
              // Balance the visible chevron and count inside the capsule.
              paddingStart: hasUnread ? 3 : 0,
              paddingEnd: hasUnread ? spacing.sm : 0,
            }}
          >
            <ChevronLeft
              {...insetIconViewBox(18)}
              size={uiDensity.headerActionIconSize}
              color={foreground}
              style={direction}
            />
            {hasUnread && (
              <AppText
                aria-hidden
                variant="body"
                weight="semibold"
                numberOfLines={1}
                style={{ color: foreground, fontVariant: ['tabular-nums'] }}
              >
                {formatBadgeCount(unreadCount)}
              </AppText>
            )}
          </View>
        }
      />
    </View>
  );
}

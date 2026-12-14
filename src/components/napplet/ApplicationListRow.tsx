import { memo, type ComponentProps } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Avatar } from '@/components/common/Avatar';
import { AppText } from '@/components/common/AppText';
import { ListRow } from '@/components/common/ListRow';
import { useDisplayName } from '@/hooks/use-display-name';
import type { ApplicationListEntry } from '@/services/explore/model';
import { spacing } from '@/theme';
import { RunningApplicationIcon } from './RunningApplicationIcon';

export const APPLICATION_LIST_ICON_SIZE = spacing['2xl'] + spacing.sm;

/** Discovery and application handoffs share one recognizable application row. */
export const ApplicationListRow = memo(function ApplicationListRow({
  application,
  onPress,
  ...interactions
}: {
  application: ApplicationListEntry;
  onPress(): void;
} & Pick<
  ComponentProps<typeof ListRow>,
  | 'onLongPress'
  | 'accessibilityActions'
  | 'onAccessibilityAction'
  | 'disabled'
  | 'active'
  | 'selectionMode'
  | 'trailing'
  | 'accessibilityRole'
  | 'accessibilityState'
>) {
  const { t } = useTranslation();
  const { name, profile } = useDisplayName(application.publisher ?? '');
  const website = application.kind === 'website';
  const description = application.description?.trim().replace(/\s+/g, ' ');
  return (
    <ListRow
      {...interactions}
      variant="list"
      title={application.title}
      subtitleMultiline
      iconWidth={APPLICATION_LIST_ICON_SIZE}
      iconAlign="start"
      verticalPadding="md"
      subtitleContent={
        website || description || application.publisher ? (
          <View style={{ gap: spacing.xs }}>
            {website ? (
              <AppText
                variant="caption"
                tone="muted"
                selectable={false}
                style={{ userSelect: 'none' }}
              >
                {t('applications.formats.website')}
              </AppText>
            ) : null}
            {description ? (
              <AppText
                variant="caption"
                tone="muted"
                numberOfLines={1}
                selectable={false}
                style={{ userSelect: 'none' }}
              >
                {description}
              </AppText>
            ) : null}
            {application.publisher ? (
              <View
                testID="discovery-publisher"
                style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}
              >
                <Avatar
                  pubkey={application.publisher}
                  picture={profile?.picture}
                  size={spacing.lg}
                />
                <AppText
                  variant="caption"
                  tone="muted"
                  numberOfLines={1}
                  selectable={false}
                  style={{ flexShrink: 1, userSelect: 'none' }}
                >
                  {name}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : undefined
      }
      icon={
        <RunningApplicationIcon
          sourceId={application.key}
          release={application}
          size={APPLICATION_LIST_ICON_SIZE}
        />
      }
      onPress={onPress}
    />
  );
});

import { renderPageScroll } from '@/components/common/PageScrollView';
import { useErrorToast } from '@/hooks/use-error-toast';
import { ActivityIndicator, FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { Widget } from '@solar-icons/react-native/category/settings/Linear/Widget';
import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { AppButton } from '@/components/common/AppButton';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { useLanguageDirection } from '@/i18n/direction';
import type { GridApp } from '@/services/explore/model';
import { spacing, useThemeColors } from '@/theme';
import { ApplicationRecentRow } from './ApplicationRecentRow';

import { type RecentAppActions } from './ApplicationRecentTile';

type Props<T extends GridApp> = Omit<RecentAppActions<T>, 'onOpen'> & {
  recent: T[];
  onOpenWebsite?: (app: T) => void;
  favoritePositions?: ReadonlyMap<string, number | null>;
  loaded?: boolean;
  error?: string | null;
  onBack?: () => void;
  loadingMore?: boolean;
  onLoadMore?: () => void;
};

export function ApplicationRecentPage<T extends GridApp>({
  recent,
  favoritePositions,
  loaded = true,
  error,
  onBack,
  loadingMore,
  onLoadMore,
  onAdd,
  onUnfavorite,
  onRemove,
  onDetails,
  onOpenWebsite,
  onPermissions,
  onShare,
}: Props<T>) {
  const { t } = useTranslation();
  useErrorToast(error, 'primary');
  const c = useThemeColors();
  const direction = useLanguageDirection();
  const clearance = useScreenHeaderClearance();
  const insets = useSafeAreaInsets();
  return (
    <AppScreen
      edges={[]}
      floatingHeader={<ScreenHeader title={t('applications.recent')} onBack={onBack} />}
    >
      <View testID="application-recent-page" style={{ flex: 1 }}>
        {error && onLoadMore ? (
          <View
            style={{
              alignItems: 'center',
              padding: spacing.md,
              paddingTop: clearance + spacing.md,
            }}
          >
            <AppButton variant="secondary" label={t('common.retry')} onPress={onLoadMore} />
          </View>
        ) : null}
        {!loaded && !error ? (
          <ActivityIndicator
            color={c.textMuted}
            style={{ padding: spacing.lg, paddingTop: clearance + spacing.lg }}
          />
        ) : (
          <FlatList
            renderScrollComponent={renderPageScroll}
            data={recent}
            keyExtractor={(app) => app.key}
            initialNumToRender={20}
            onEndReached={error ? undefined : onLoadMore}
            onEndReachedThreshold={0.25}
            ListFooterComponent={
              loadingMore ? (
                <ActivityIndicator color={c.textMuted} style={{ padding: spacing.lg }} />
              ) : null
            }
            contentContainerStyle={{
              direction,
              paddingTop: error && onLoadMore ? 0 : clearance,
              paddingBottom: Math.max(insets.bottom, spacing.xl),
              flexGrow: 1,
            }}
            ListEmptyComponent={
              error ? null : (
                <View
                  style={{
                    flex: 1,
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: spacing.xl,
                    gap: spacing.lg,
                  }}
                >
                  <Widget size={spacing['3xl']} color={c.textMuted} />
                  <AppText variant="title" align="center">
                    {t('applications.empty_title')}
                  </AppText>
                  <AppText tone="muted" align="center">
                    {t('applications.empty_description')}
                  </AppText>
                </View>
              )
            }
            renderItem={({ item }) => (
              <ApplicationRecentRow
                app={item}
                testID={`all-recent-app-${item.key}`}
                desktopPosition={
                  favoritePositions ? (favoritePositions.get(item.key) ?? null) : undefined
                }
                onAdd={onAdd}
                onUnfavorite={onUnfavorite}
                onRemove={onRemove}
                onDetails={onDetails}
                onOpenWebsite={onOpenWebsite}
                onPermissions={onPermissions}
                onShare={onShare}
              />
            )}
          />
        )}
      </View>
    </AppScreen>
  );
}

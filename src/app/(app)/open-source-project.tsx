import { renderPageScroll } from '@/components/common/PageScrollView';
import { useErrorToast } from '@/hooks/use-error-toast';
import { SquareArrowRightUp } from '@solar-icons/react-native/category/arrows/Linear/SquareArrowRightUp';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { AppButton } from '@/components/common/AppButton';
import { ListGroup } from '@/components/common/ListGroup';
import { ListRow } from '@/components/common/ListRow';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SectionLabel } from '@/components/common/SectionLabel';
import { InvalidRouteRedirect } from '@/components/navigation/InvalidRouteRedirect';
import { LicenseState } from '@/components/licenses/LicenseState';
import { useLicenseCatalog, useProjectNotices } from '@/hooks/use-licenses';
import { routeOpaqueIdParam } from '@/lib/navigation/route-params';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { IS_ELECTRON } from '@/lib/platform';
import {
  openProjectUrl,
  openRuntimeNotices,
  type NoticeChunk,
} from '@/services/licenses/licenses.service';
import { spacing, useThemeColors } from '@/theme';

const EMPTY_CHUNKS: readonly NoticeChunk[] = [];
const chunkKey = (chunk: NoticeChunk) => chunk.key;
function renderChunk({ item }: { item: NoticeChunk }) {
  return (
    <View>
      {item.title ? (
        <View style={{ paddingTop: spacing.xl, paddingBottom: spacing.md }}>
          <AppText variant="caption" tone="muted" selectable>
            {item.title}
          </AppText>
        </View>
      ) : null}
      <AppText selectable language="en">
        {item.text}
      </AppText>
    </View>
  );
}

export default function OpenSourceProject() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const parsedId = routeOpaqueIdParam(params.id);
  const id = parsedId ?? '';
  const { t } = useTranslation();
  const c = useThemeColors();
  const direction = useDirectionalIconStyle();
  const { catalog, error: catalogError, retry: retryCatalog } = useLicenseCatalog();
  const project = typeof id === 'string' ? catalog?.byId.get(id) : undefined;
  const { chunks, error, retry } = useProjectNotices(project);
  useErrorToast((catalogError || error) && 'licenses.load_failed');
  const [linkError, setLinkError] = useState(false);
  useErrorToast(linkError && 'licenses.link_failed');
  const titleClearance = useScreenHeaderClearance();
  const external = <SquareArrowRightUp size={18} color={c.textMuted} style={direction} />;
  const openUrl = (url: string) => {
    setLinkError(false);
    void openProjectUrl(url).catch(() => setLinkError(true));
  };
  if (!parsedId) return <InvalidRouteRedirect />;
  return (
    <AppScreen edges={['bottom']} floatingHeader={<ScreenHeader title={t('licenses.details')} />}>
      <FlatList
        renderScrollComponent={renderPageScroll}
        key={id}
        data={chunks ?? EMPTY_CHUNKS}
        keyExtractor={chunkKey}
        renderItem={renderChunk}
        initialNumToRender={3}
        maxToRenderPerBatch={3}
        windowSize={3}
        contentContainerStyle={{
          paddingTop: titleClearance + spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingBottom: spacing['3xl'],
        }}
        ListHeaderComponent={
          project ? (
            <View style={{ gap: spacing.xl }}>
              <View style={{ gap: spacing.sm }}>
                <AppText variant="title" selectable>
                  {project.name}
                </AppText>
                {project.version ? (
                  <AppText tone="muted">{t('about.version', { version: project.version })}</AppText>
                ) : null}
                <AppText tone="muted" selectable>
                  {project.license || t('licenses.see_notices')}
                </AppText>
              </View>
              {project.repository || project.website ? (
                <ListGroup>
                  {project.repository ? (
                    <ListRow
                      title={t('licenses.repository')}
                      trailing={external}
                      onPress={() => openUrl(project.repository!)}
                    />
                  ) : null}
                  {project.website && project.website !== project.repository ? (
                    <ListRow
                      title={t('licenses.website')}
                      trailing={external}
                      onPress={() => openUrl(project.website!)}
                    />
                  ) : null}
                </ListGroup>
              ) : null}
              {IS_ELECTRON && project.name === 'electron' ? (
                <ListRow
                  title={t('licenses.runtime_notices')}
                  trailing={external}
                  onPress={() => {
                    setLinkError(false);
                    void openRuntimeNotices().catch(() => setLinkError(true));
                  }}
                />
              ) : null}
              <SectionLabel>{t('licenses.notices')}</SectionLabel>
            </View>
          ) : null
        }
        ListEmptyComponent={
          catalogError ? (
            <View style={{ padding: spacing.xl }}>
              <AppButton variant="secondary" label={t('common.retry')} onPress={retryCatalog} />
            </View>
          ) : catalog && !project ? (
            <LicenseState title={t('licenses.not_found')} />
          ) : error ? (
            <View style={{ padding: spacing.xl }}>
              <AppButton variant="secondary" label={t('common.retry')} onPress={retry} />
            </View>
          ) : project ? (
            <View style={{ padding: spacing.xl }} />
          ) : null
        }
      />
    </AppScreen>
  );
}

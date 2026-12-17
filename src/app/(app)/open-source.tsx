import { renderPageScroll } from '@/components/common/PageScrollView';
import { router, useIsFocused } from 'expo-router';
import { memo, type ReactElement, useDeferredValue, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Keyboard, StyleSheet, View } from 'react-native';

import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { AppButton } from '@/components/common/AppButton';
import { useErrorToast } from '@/hooks/use-error-toast';
import { DirectionalChevron } from '@/components/common/DirectionalChevron';
import { ListRow, ROW_CONTENT_INSET } from '@/components/common/ListRow';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { LicenseState } from '@/components/licenses/LicenseState';
import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import { PageSearch } from '@/components/search/PageSearch';
import { useLicenseCatalog } from '@/hooks/use-licenses';
import { searchLicensedProjects, type LicensedProject } from '@/services/licenses/licenses.service';
import { useLicenseBrowserStore } from '@/stores/license-browser.store';
import { spacing, useThemeColors } from '@/theme';

const EMPTY_PROJECTS: readonly LicensedProject[] = [];

const ProjectRow = memo(function ProjectRow({ project }: { project: LicensedProject }) {
  const c = useThemeColors();
  const { t } = useTranslation();
  return (
    <ListRow
      variant="list"
      title={project.name}
      subtitle={[project.version, project.license || t('licenses.see_notices')]
        .filter(Boolean)
        .join(' · ')}
      trailing={<DirectionalChevron size={18} color={c.textMuted} />}
      onPress={() => router.push({ pathname: '/open-source-project', params: { id: project.id } })}
    />
  );
});
const renderProject = ({ item }: { item: LicensedProject }) => <ProjectRow project={item} />;
const projectKey = (project: LicensedProject) => project.id;

function ProjectSeparator() {
  const c = useThemeColors();
  return (
    <View
      style={{
        height: StyleSheet.hairlineWidth,
        backgroundColor: c.border,
        marginStart: ROW_CONTENT_INSET,
      }}
    />
  );
}

export default function OpenSource() {
  const { t } = useTranslation();
  const { catalog, error, retry } = useLicenseCatalog();
  useErrorToast(error && 'licenses.load_failed');
  const query = useLicenseBrowserStore((state) => state.query);
  const setQuery = useLicenseBrowserStore((state) => state.setQuery);
  const focused = useIsFocused();
  const [active, setActive] = useState(query.trim().length > 0);
  const deferredQuery = useDeferredValue(query);
  const projects = useMemo(
    () => (catalog ? searchLicensedProjects(catalog, deferredQuery) : EMPTY_PROJECTS),
    [catalog, deferredQuery],
  );
  const titleClearance = useScreenHeaderClearance();
  const openSearch = () => setActive(true);
  function closeSearch() {
    setActive(false);
    setQuery('');
    Keyboard.dismiss();
  }
  function renderList(searching: boolean, footer?: ReactElement, topClearance = 0) {
    const data = searching ? projects : (catalog?.projects ?? EMPTY_PROJECTS);
    return (
      <FlatList
        renderScrollComponent={renderPageScroll}
        key={searching ? deferredQuery : 'catalog'}
        data={data}
        keyExtractor={projectKey}
        renderItem={renderProject}
        ItemSeparatorComponent={ProjectSeparator}
        initialNumToRender={12}
        windowSize={5}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={
          searching
            ? { paddingTop: topClearance }
            : { paddingTop: titleClearance + spacing.sm, paddingBottom: spacing.xl }
        }
        ListHeaderComponent={
          !searching && catalog ? (
            <View
              style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.sm }}
            >
              <AppText tone="muted">{t('licenses.intro')}</AppText>
              <AppText variant="caption" tone="muted">
                {t('licenses.count', { count: data.length })}
              </AppText>
            </View>
          ) : null
        }
        ListEmptyComponent={
          error ? (
            <View style={{ padding: spacing.xl }}>
              <AppButton variant="secondary" label={t('common.retry')} onPress={retry} />
            </View>
          ) : catalog ? (
            <LicenseState title={t('licenses.no_results')} />
          ) : null
        }
        ListFooterComponent={footer}
      />
    );
  }
  return (
    <PageSearch
      active={active}
      focused={focused}
      closeOnBlur={false}
      query={query}
      onChangeText={setQuery}
      placeholder={t('licenses.search')}
      onActivate={openSearch}
      onClose={closeSearch}
      renderResults={(footer, topClearance) =>
        query.trim() ? renderList(true, footer, topClearance) : null
      }
    >
      <AppScreen
        edges={['bottom']}
        floatingHeader={
          <ScreenHeader
            title={t('about.open_source')}
            railItems={[{ symbol: 'Search', label: t('licenses.search'), onPress: openSearch }]}
            right={<HeaderSearchButton label={t('licenses.search')} onPress={openSearch} />}
          />
        }
      >
        {renderList(false)}
      </AppScreen>
    </PageSearch>
  );
}

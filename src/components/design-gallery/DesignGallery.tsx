import { renderPageScroll } from '@/components/common/PageScrollView';
import { IS_WEB } from '@/lib/platform';
import { Asset } from 'expo-asset';
import Check from 'lucide-react-native/icons/check';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { AppContentColumn } from '@/components/common/AppContentColumn';
import { AppButton } from '@/components/common/AppButton';
import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { HEADER_ACTION_MENU_ICON_SIZE } from '@/components/common/HeaderActionMenu';
import {
  HeaderActionMenuButton,
  type HeaderActionMenuButtonItem,
} from '@/components/common/HeaderActionMenuButton';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SearchBar } from '@/components/search/SearchBar';
import { EffectiveColorSchemeContext } from '@/theme/effective-color-scheme';
import { iconStrokeWidth, spacing, useThemeColors } from '@/theme';

import { componentExamples, type GalleryExample } from './examples';
import { tokenExamples } from './tokens';

type GalleryPage = 'components' | 'tokens' | 'guidelines';
type PreviewTheme = 'system' | 'light' | 'dark';

type Guideline = { title: string; paragraphs: string[] };

async function readGuidelines(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../../docs/DESIGN.md'));
  if (IS_WEB) {
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('Design guidelines are unavailable');
    return response.text();
  }
  await asset.downloadAsync();
  if (!asset.localUri) throw new Error('Design guidelines are unavailable');
  const { File } = await import('expo-file-system');
  return new File(asset.localUri).text();
}

function parseGuidelines(source: string): Guideline[] {
  return source
    .trim()
    .split(/^## /m)
    .map((section) => {
      const lines = section.trim().split(/\r?\n/);
      const title = lines.shift()?.replace(/^# /, '') ?? '';
      const text = lines.join('\n');
      const paragraphs = text
        .split(/\n\s*\n|\n(?=- )/)
        .map((paragraph) =>
          paragraph
            .trim()
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
            .replace(/\x60/g, '')
            .replace(/^\s*- /, '• ')
            .replace(/\n[ \t]*/g, ' '),
        )
        .filter(Boolean);
      return { title, paragraphs };
    })
    .filter(({ title }) => title.length > 0);
}

export function DesignGallery() {
  const [theme, setTheme] = useState<PreviewTheme>('system');
  return (
    <EffectiveColorSchemeContext.Provider value={theme === 'system' ? null : theme}>
      <GalleryScreen theme={theme} onThemeChange={setTheme} />
    </EffectiveColorSchemeContext.Provider>
  );
}

function GalleryScreen({
  theme,
  onThemeChange,
}: {
  theme: PreviewTheme;
  onThemeChange: (theme: PreviewTheme) => void;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const topClearance = useScreenHeaderClearance();
  const [page, setPage] = useState<GalleryPage>('components');
  const [query, setQuery] = useState('');
  const match = query.trim().toLowerCase();
  const [guidelines, setGuidelines] = useState<Guideline[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (page !== 'guidelines' || guidelines) return;
    let current = true;
    void readGuidelines().then(
      (text) => {
        if (current) setGuidelines(parseGuidelines(text));
      },
      () => {
        if (current) setLoadFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [page, guidelines, attempt]);

  const examples = page === 'components' ? componentExamples : tokenExamples;
  const entries =
    page === 'guidelines'
      ? (guidelines ?? []).filter(({ title, paragraphs }) =>
          [title, ...paragraphs].join(' ').toLowerCase().includes(match),
        )
      : examples.filter(
          ({ title, names, keywords = [], labelKeys = [] }) =>
            !match ||
            [t(title), ...names, ...keywords, ...labelKeys.map((key) => t(key))].some((term) =>
              term.toLowerCase().includes(match),
            ),
        );

  const indicator = (selected: boolean) => (
    <Check
      size={HEADER_ACTION_MENU_ICON_SIZE}
      strokeWidth={iconStrokeWidth.default}
      color={selected ? c.text : 'transparent'}
    />
  );

  const menuLabel = t('design_gallery.options');
  const items: HeaderActionMenuButtonItem[] = [
    ...(['components', 'tokens', 'guidelines'] as const).map((key) => ({
      key,
      title: t(`design_gallery.${key}`),
      selected: page === key,
      icon: indicator(page === key),
      onPress: () => {
        if (page === key) return;
        setQuery('');
        setPage(key);
      },
    })),
    ...(['system', 'light', 'dark'] as const).map((key) => ({
      key,
      title: t(key === 'system' ? 'design_gallery.current_theme' : `appearance.${key}`),
      selected: theme === key,
      separatorBefore: key === 'system',
      icon: indicator(theme === key),
      onPress: () => onThemeChange(key),
    })),
  ];
  return (
    <AppScreen
      edges={['bottom']}
      floatingHeader={
        <ScreenHeader
          railItems={[{ label: menuLabel, symbol: 'Ellipsis', menu: items }]}
          title={t(page === 'components' ? 'design_gallery.title' : `design_gallery.${page}`)}
          right={<HeaderActionMenuButton symbol="ellipsis" label={menuLabel} items={items} />}
        />
      }
    >
      <AppContentColumn>
        <FlatList<Guideline | GalleryExample>
          renderScrollComponent={renderPageScroll}
          key={page}
          data={entries}
          keyExtractor={(entry) => entry.title}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: spacing.lg,
            paddingTop: topClearance + spacing.sm,
            paddingBottom: spacing.xl,
            gap: spacing.xl,
          }}
          ListHeaderComponent={
            <SearchBar
              placeholder={t('design_gallery.filter')}
              value={query}
              onChangeText={setQuery}
            />
          }
          ListEmptyComponent={
            page === 'guidelines' && !guidelines ? (
              loadFailed ? (
                <AppButton
                  label={t('common.retry')}
                  variant="secondary"
                  onPress={() => {
                    setLoadFailed(false);
                    setAttempt((value) => value + 1);
                  }}
                />
              ) : (
                <AppText tone="muted">{t('design_gallery.loading')}</AppText>
              )
            ) : (
              <AppText tone="muted">{t('search.empty')}</AppText>
            )
          }
          renderItem={({ item }) => (
            <View style={{ gap: spacing.sm }}>
              <AppText variant="subtitle" accessibilityRole="header">
                {'paragraphs' in item ? item.title : t(item.title)}
              </AppText>
              {'paragraphs' in item ? (
                item.paragraphs.map((paragraph, index) => (
                  <AppText
                    key={index}
                    selectable
                    style={{ writingDirection: 'ltr', textAlign: 'left' }}
                  >
                    {paragraph}
                  </AppText>
                ))
              ) : (
                <>
                  <AppText variant="caption" style={{ color: c.textMuted }} selectable>
                    {item.names.join(' · ')}
                  </AppText>
                  <item.Example />
                </>
              )}
            </View>
          )}
        />
      </AppContentColumn>
    </AppScreen>
  );
}

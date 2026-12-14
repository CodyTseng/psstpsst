import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Platform, View } from 'react-native';

import { AppContentColumn } from '@/components/common/AppContentColumn';
import { AppButton } from '@/components/common/AppButton';
import { AppInput } from '@/components/common/AppInput';
import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { EffectiveColorSchemeContext } from '@/theme/effective-color-scheme';
import { spacing, useThemeColors } from '@/theme';

import { componentExamples, type GalleryExample } from './examples';
import { tokenExamples } from './tokens';

type GalleryTab = 'components' | 'tokens' | 'guidelines';
type PreviewTheme = 'system' | 'light' | 'dark';

type Guideline = { title: string; paragraphs: string[] };

async function readGuidelines(): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../../docs/DESIGN.md'));
  if (Platform.OS === 'web') {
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
  const [tab, setTab] = useState<GalleryTab>('components');
  const [query, setQuery] = useState('');
  const match = query.trim().toLowerCase();
  const [guidelines, setGuidelines] = useState<Guideline[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (tab !== 'guidelines' || guidelines) return;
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
  }, [tab, guidelines, attempt]);

  const examples = tab === 'components' ? componentExamples : tokenExamples;
  const entries =
    tab === 'guidelines'
      ? (guidelines ?? []).filter(({ title, paragraphs }) =>
          [title, ...paragraphs].join(' ').toLowerCase().includes(match),
        )
      : examples.filter(({ title, names }) =>
          [t(title), ...names].join(' ').toLowerCase().includes(match),
        );

  return (
    <AppScreen
      edges={['bottom']}
      floatingHeader={<ScreenHeader title={t('design_gallery.title')} />}
    >
      <AppContentColumn>
        <FlatList<Guideline | GalleryExample>
          key={tab}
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
            <View style={{ gap: spacing.sm }}>
              <SegmentedControl
                value={tab}
                onChange={(next) => {
                  setQuery('');
                  setTab(next);
                }}
                options={[
                  { value: 'components', label: t('design_gallery.components') },
                  { value: 'tokens', label: t('design_gallery.tokens') },
                  { value: 'guidelines', label: t('design_gallery.guidelines') },
                ]}
              />
              <SegmentedControl
                value={theme}
                onChange={onThemeChange}
                options={[
                  { value: 'system', label: t('design_gallery.current_theme') },
                  { value: 'light', label: t('appearance.light') },
                  { value: 'dark', label: t('appearance.dark') },
                ]}
              />
              <AppInput
                accessibilityLabel={t('design_gallery.filter')}
                placeholder={t('design_gallery.filter')}
                autoCorrect={false}
                value={query}
                onChangeText={setQuery}
              />
            </View>
          }
          ListEmptyComponent={
            tab === 'guidelines' && !guidelines ? (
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

import { PageScrollView } from '@/components/common/PageScrollView';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AccentPicker } from '@/components/common/AccentPicker';
import { AppScreen } from '@/components/common/AppScreen';
import { OptionGroup } from '@/components/common/OptionGroup';
import { ListGroup } from '@/components/common/ListGroup';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SectionLabel } from '@/components/common/SectionLabel';
import { ChatWallpaperRow } from '@/components/settings/chat-wallpaper-row';
import { type ThemePreference, useThemeStore } from '@/stores/theme.store';
import { spacing } from '@/theme';

const MODES: { value: ThemePreference; labelKey: string }[] = [
  { value: 'system', labelKey: 'appearance.system' },
  { value: 'light', labelKey: 'appearance.light' },
  { value: 'dark', labelKey: 'appearance.dark' },
];

/** Device-level theme mode, accent colour, and default chat wallpaper. */
export default function AppearanceSettings() {
  const { t } = useTranslation();
  const titleClearance = useScreenHeaderClearance();
  const preference = useThemeStore((s) => s.preference);
  const setPreference = useThemeStore((s) => s.setPreference);

  return (
    <AppScreen edges={[]} floatingHeader={<ScreenHeader title={t('settings.appearance')} />}>
      <PageScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: titleClearance + spacing.sm,
          paddingBottom: spacing['2xl'],
          gap: spacing.xl,
        }}
      >
        <View style={{ gap: spacing.sm }}>
          <SectionLabel>{t('appearance.mode')}</SectionLabel>
          <OptionGroup
            label={t('appearance.mode')}
            value={preference}
            options={MODES.map(({ value, labelKey }) => ({ value, label: t(labelKey) }))}
            onChange={setPreference}
          />
        </View>

        <View style={{ gap: spacing.sm }}>
          <SectionLabel>{t('appearance.color')}</SectionLabel>
          <AccentPicker />
        </View>

        <ListGroup>
          <ChatWallpaperRow />
        </ListGroup>
      </PageScrollView>
    </AppScreen>
  );
}

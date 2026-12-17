import { PageScrollView } from '@/components/common/PageScrollView';
import { useTranslation } from 'react-i18next';

import { OptionGroup } from '@/components/common/OptionGroup';
import { AppScreen } from '@/components/common/AppScreen';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { LANGUAGE_NAMES, LANGUAGES } from '@/i18n';
import { type LanguagePreference, useLanguageStore } from '@/stores/language.store';
import { spacing } from '@/theme';

/**
 * Each language is labelled in its own native script (not translated), so a user
 * who can't read the current language can still find theirs. "Follow system" is
 * the one option that tracks the current locale, so it is translated.
 */
const OPTIONS: { value: LanguagePreference; label: string }[] = [
  { value: 'system', label: '' },
  ...LANGUAGES.map((language) => ({
    value: language,
    label: LANGUAGE_NAMES[language],
  })),
];

/**
 * Language — follow the OS, or lock to one of the shipped languages. The choice
 * persists per device and applies app-wide the instant it's tapped (cf.
 * Appearance, DESIGN §2).
 */
export default function LanguageSettings() {
  const { t } = useTranslation();
  const titleClearance = useScreenHeaderClearance();
  const preference = useLanguageStore((s) => s.preference);
  const setPreference = useLanguageStore((s) => s.setPreference);

  return (
    <AppScreen edges={[]} floatingHeader={<ScreenHeader title={t('settings.language')} />}>
      <PageScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: titleClearance + spacing.sm,
          paddingBottom: spacing['2xl'],
        }}
      >
        <OptionGroup
          label={t('settings.language')}
          value={preference}
          options={OPTIONS.map(({ value, label }) => ({
            value,
            label: value === 'system' ? t('language.system') : label,
          }))}
          onChange={(value) => void setPreference(value)}
        />
      </PageScrollView>
    </AppScreen>
  );
}

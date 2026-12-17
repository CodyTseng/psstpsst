import { PageScrollView } from '@/components/common/PageScrollView';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { OptionGroup } from '@/components/common/OptionGroup';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { CustomDateFormatSetting } from '@/components/settings/CustomDateFormatSetting';
import {
  setDateTimePreferences,
  type TimeFormat,
  type DateFormat,
} from '@/services/preferences/date-time-preferences';
import { useDateTimePreferences } from '@/stores/date-time.store';
import { spacing } from '@/theme';

const TIMES: TimeFormat[] = ['system', '12h', '24h'];
const DATES: Exclude<DateFormat, 'custom'>[] = ['system', 'ymd', 'dmy', 'mdy'];
const EXAMPLES = {
  '12h': '1:05 PM',
  '24h': '13:05',
  ymd: '2026-01-05',
  dmy: '05-01-2026',
  mdy: '01-05-2026',
};

export default function DateTimeSettings() {
  const { t } = useTranslation();
  const { timeFormat, dateFormat, customDateFormat } = useDateTimePreferences();
  const clearance = useScreenHeaderClearance();
  return (
    <AppScreen edges={[]} floatingHeader={<ScreenHeader title={t('date_time.title')} />}>
      <PageScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: clearance + spacing.sm,
          paddingBottom: spacing['2xl'],
          gap: spacing.xl,
        }}
      >
        <View style={{ gap: spacing.sm }}>
          <AppText variant="caption" tone="muted">
            {t('date_time.time_format')}
          </AppText>
          <OptionGroup
            label={t('date_time.time_format')}
            value={timeFormat}
            options={TIMES.map((value) => ({
              value,
              label: t(`date_time.${value === 'system' ? 'auto' : value}`),
              detail: value === 'system' ? undefined : EXAMPLES[value],
            }))}
            onChange={(value) => void setDateTimePreferences({ timeFormat: value })}
          />
        </View>
        <View style={{ gap: spacing.sm }}>
          <AppText variant="caption" tone="muted">
            {t('date_time.date_format')}
          </AppText>
          <OptionGroup
            label={t('date_time.date_format')}
            value={dateFormat}
            options={DATES.map((value) => ({
              value,
              label: t(`date_time.${value === 'system' ? 'auto' : value}`),
              detail: value === 'system' ? undefined : EXAMPLES[value],
            }))}
            onChange={(value) => void setDateTimePreferences({ dateFormat: value })}
          >
            <CustomDateFormatSetting
              selected={dateFormat === 'custom'}
              pattern={customDateFormat}
            />
          </OptionGroup>
        </View>
      </PageScrollView>
    </AppScreen>
  );
}

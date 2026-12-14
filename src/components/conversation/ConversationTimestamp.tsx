import { AppText } from '@/components/common/AppText';
import { formatListTime } from '@/lib/time';
import { useDateTimePreferences } from '@/stores/date-time.store';
import { useEffectiveColorScheme } from '@/theme';

/** Keep format subscriptions local and visible to React Compiler's dependency analysis. */
export function ConversationTimestamp({ timestamp, nowTs }: { timestamp: number; nowTs?: number }) {
  const preferences = useDateTimePreferences();
  const scheme = useEffectiveColorScheme();
  const label = formatListTime(timestamp, nowTs, preferences);
  return (
    <AppText
      variant="caption"
      tone="subtle"
      weight="regular"
      numberOfLines={1}
      style={{ flexShrink: 0, opacity: scheme === 'dark' ? 0.84 : 1 }}
    >
      {label}
    </AppText>
  );
}

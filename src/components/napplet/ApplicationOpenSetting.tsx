import { useErrorToast } from '@/hooks/use-error-toast';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ListGroup } from '@/components/common/ListGroup';
import { ListRow } from '@/components/common/ListRow';
import { Toggle } from '@/components/common/Toggle';
import { useApplicationWindowPreference } from '@/hooks/use-application-window-preference';
import type { ExploreEntry } from '@/services/explore/model';
import { platform } from '@/platform';
import { spacing } from '@/theme';

type Props = { entry: ExploreEntry; account: string; onOpenWindow?(): void };

export function ApplicationOpenSetting({ entry, account, onOpenWindow }: Props) {
  if (entry.kind === 'napp' || entry.kind === 'napplet') return null;
  if (!platform.napplet.windows && !platform.napplet.tasks) return null;
  return (
    <ApplicationOpenPreference
      key={`${account}:${entry.kind}:${entry.address}`}
      entry={entry}
      account={account}
      onOpenWindow={onOpenWindow}
    />
  );
}

function ApplicationOpenPreference({ entry, account, onOpenWindow }: Props) {
  const { t } = useTranslation();
  const { value, saving, error, change } = useApplicationWindowPreference(entry, account);
  useErrorToast(error && 'applications.request_failed');
  return (
    <View style={{ gap: spacing.sm }}>
      <ListGroup>
        {onOpenWindow ? (
          <ListRow title={t('applications.open_in_new_window')} onPress={onOpenWindow} />
        ) : null}
        <ListRow
          title={t('applications.default_open_in_new_window')}
          loading={value === undefined && !error}
          trailing={
            value !== undefined ? (
              <Toggle
                accessibilityLabel={t('applications.default_open_in_new_window')}
                value={value}
                disabled={saving}
                onValueChange={(next) => {
                  void change(next);
                }}
              />
            ) : undefined
          }
        />
      </ListGroup>
    </View>
  );
}

import { useErrorToast } from '@/hooks/use-error-toast';
import { useTranslation } from 'react-i18next';
import { DirectionalChevron } from '@/components/common/DirectionalChevron';
import { ListGroup } from '@/components/common/ListGroup';
import { ListRow } from '@/components/common/ListRow';
import { Toggle } from '@/components/common/Toggle';
import { useApplicationWindowPreference } from '@/hooks/use-application-window-preference';
import type { ExploreEntry } from '@/services/explore/model';
import { platform } from '@/platform';
import { spacing, uiDensity, useThemeColors } from '@/theme';

type Props = {
  entry: ExploreEntry;
  account: string;
  onOpenWindow?(): void;
  onShortcut?(): void;
};

export function ApplicationOpenSetting({ entry, account, onOpenWindow, onShortcut }: Props) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const showPreference = entry.kind !== 'napp' && entry.kind !== 'napplet';
  const shortcut = platform.napplet.tasks?.shortcuts && onShortcut;
  if (!platform.napplet.windows && !platform.napplet.tasks) return null;
  if (!showPreference && !shortcut) return null;
  return (
    <ListGroup separatorInset={uiDensity.listRowHorizontalPadding}>
      {showPreference && onOpenWindow ? (
        <ListRow title={t('applications.open_in_new_window')} onPress={onOpenWindow} />
      ) : null}
      {showPreference ? (
        <ApplicationOpenPreference
          key={`${account}:${entry.kind}:${entry.address}`}
          entry={entry}
          account={account}
        />
      ) : null}
      {shortcut ? (
        <ListRow
          title={t('applications.add_to_home')}
          trailing={<DirectionalChevron size={spacing.lg} color={c.textMuted} />}
          onPress={shortcut}
        />
      ) : null}
    </ListGroup>
  );
}

function ApplicationOpenPreference({ entry, account }: Props) {
  const { t } = useTranslation();
  const { value, saving, error, change } = useApplicationWindowPreference(entry, account);
  useErrorToast(error && 'applications.request_failed');
  return (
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
  );
}

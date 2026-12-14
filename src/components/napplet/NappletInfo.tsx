import {
  applicationPresentation,
  type ApplicationInfo as ApplicationPresentation,
} from '@/services/explore/model';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { DirectionalChevron } from '@/components/common/DirectionalChevron';
import { ListRow } from '@/components/common/ListRow';
import { useDisplayName } from '@/hooks/use-display-name';
import type { NappletRelease } from '@/services/napplet/protocol';
import { spacing, useThemeColors } from '@/theme';
import { ApplicationIdentity, type IdentityAction } from './ApplicationIdentity';
import { NappletRequiredAccess } from './NappletRequiredAccess';

/** One information layout for details, runtime information and launch consent. */
export function NappletInfo({
  release,
  onPublisher,
  notice,
}: {
  release: NappletRelease;
  onPublisher(): void;
  notice?: ReactNode;
}) {
  return (
    <ApplicationInfo
      release={applicationPresentation(release)}
      onPublisher={onPublisher}
      notice={notice}
    />
  );
}

export function ApplicationInfo({
  release,
  onPublisher,
  notice,
  action,
  actionPlacement = 'identity',
  unsupported,
  onPlacementReady,
}: {
  release: ApplicationPresentation;
  onPublisher(): void;
  notice?: ReactNode;
  action?: IdentityAction;
  actionPlacement?: 'identity' | 'below' | 'responsive';
  unsupported?: readonly string[];
  onPlacementReady?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View testID="napplet-info" style={{ gap: spacing.lg }}>
      <ApplicationIdentity
        release={release}
        action={actionPlacement !== 'below' ? action : undefined}
        wrapActions={actionPlacement === 'responsive'}
        subtitle={release.kind ? t(`applications.formats.${release.kind}`) : undefined}
        onPlacementReady={onPlacementReady}
      />
      {actionPlacement === 'below' ? (typeof action === 'function' ? action(false) : action) : null}
      {release.publisher ? <PublisherRow pubkey={release.publisher} onPress={onPublisher} /> : null}
      {release.local ? (
        <AppText variant="caption" tone="muted">
          {t('applications.local_unsigned_notice')}
        </AppText>
      ) : null}
      {release.description.trim() ? <AppText selectable>{release.description}</AppText> : null}
      {release.origin ? (
        <AppText variant="caption" tone="muted" selectable>
          {release.origin}
        </AppText>
      ) : null}
      {notice}
      <NappletRequiredAccess release={release} unsupported={unsupported} />
    </View>
  );
}
function PublisherRow({ pubkey, onPress }: { pubkey: string; onPress: () => void }) {
  const { t } = useTranslation();
  const c = useThemeColors();
  const { name, profile } = useDisplayName(pubkey);
  return (
    <ListRow
      variant="inline"
      compact
      title={t('applications.publisher')}
      titleTone="muted"
      value={name}
      valueTone="default"
      valueLeading={<Avatar pubkey={pubkey} picture={profile?.picture} size={spacing.xl} />}
      trailing={<DirectionalChevron size={spacing.lg} color={c.textMuted} />}
      onPress={onPress}
    />
  );
}

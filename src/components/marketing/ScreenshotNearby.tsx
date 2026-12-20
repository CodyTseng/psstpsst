import { PageScrollView } from '@/components/common/PageScrollView';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { Avatar } from '@/components/common/Avatar';
import { DirectionalChevron } from '@/components/common/DirectionalChevron';
import { ListGroup } from '@/components/common/ListGroup';
import { ListRow } from '@/components/common/ListRow';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SelfBadge } from '@/components/common/SelfBadge';
import { Toggle } from '@/components/common/Toggle';
import { NearbyPeerListItem } from '@/components/proximity/NearbyPeerListItem';
import { useScreenshotPreviewAvatar } from '@/hooks/use-screenshot-preview-avatar';
import { abbreviateNpub } from '@/lib/nostr/format';
import { pubkeyToNpub } from '@/lib/nostr/keys';
import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';
import { radius, spacing, uiDensity, useThemeColors } from '@/theme';

import { buildScreenshotConversations } from './screenshot-preview-data';

const selfPubkey = '4'.repeat(64);
const noAction = () => {};

/** Sample identities have no Bluetooth session or device actions. */
export function ScreenshotNearby() {
  const { t } = useTranslation();
  const c = useThemeColors();
  const top = useScreenHeaderClearance();
  const { bottom } = useSafeAreaInsets();
  const anchor = useScreenshotPreviewStore((state) => state.timelineAnchorMs);
  const avatar = useScreenshotPreviewAvatar();
  const peers = buildScreenshotConversations(anchor).slice(0, 4);
  return (
    <AppScreen edges={[]} floatingHeader={<ScreenHeader title={t('nearby.title')} />}>
      <PageScrollView
        contentContainerStyle={{
          paddingTop: top + spacing.sm,
          paddingHorizontal: spacing.lg,
          paddingBottom: bottom + spacing.xl,
          gap: spacing.lg,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: uiDensity.settingsIdentityGap,
            padding: uiDensity.settingsIdentityPadding,
            borderRadius: radius.lg,
            borderWidth: 1,
            borderColor: c.border,
            backgroundColor: c.surfaceElevated,
          }}
        >
          <Avatar
            pubkey={selfPubkey}
            picture={avatar}
            size={uiDensity.settingsIdentityAvatarSize}
          />
          <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
            <AppText variant="subtitle" weight="semibold">
              Alex
            </AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
              <SelfBadge />
              <AppText variant="caption" tone="muted" numberOfLines={1}>
                {abbreviateNpub(pubkeyToNpub(selfPubkey))}
              </AppText>
            </View>
          </View>
          <DirectionalChevron size={uiDensity.headerActionIconSize} color={c.textMuted} />
        </View>
        <ListGroup>
          <ListRow
            title={t('nearby.visibility_title')}
            subtitle={t('nearby.visibility_description')}
            trailing={
              <Toggle
                value
                accessibilityLabel={t('nearby.visibility_title')}
                onValueChange={noAction}
              />
            }
          />
          <ListRow
            title={t('nearby.blocked_devices')}
            trailing={
              <DirectionalChevron size={uiDensity.headerActionIconSize} color={c.textMuted} />
            }
          />
        </ListGroup>
        <View style={{ gap: spacing.sm }}>
          <AppText variant="caption" tone="muted">
            {t('nearby.people')}
          </AppText>
          <View style={{ marginHorizontal: -spacing.lg }}>
            {peers.map((peer, index) => (
              <NearbyPeerListItem
                key={peer.id}
                pubkey={peer.pubkey}
                picture={peer.picture}
                displayName={peer.name}
                secondaryText={t('nearby.signal_strength', { rssi: -43 - index * 5 })}
                onPress={noAction}
              />
            ))}
          </View>
        </View>
      </PageScrollView>
    </AppScreen>
  );
}

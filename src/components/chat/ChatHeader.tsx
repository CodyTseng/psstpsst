import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useHeaderLayout } from '@/hooks/use-header-top-inset';
import { SystemRail, useSystemRail } from '@/components/navigation/SystemRail';

import { Avatar } from '@/components/common/Avatar';
import { GroupAvatar } from '@/components/common/GroupAvatar';
import { AppText } from '@/components/common/AppText';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { HeaderBackButton } from '@/components/common/HeaderBackButton';
import { InteractivePressable } from '@/components/common/InteractivePressable';
import { NoteToSelfAvatar } from '@/components/common/NoteToSelfAvatar';
import { SelfBadge } from '@/components/common/SelfBadge';
import { useContact } from '@/hooks/use-contacts';
import { useProfile } from '@/hooks/use-profile';
import { useGroupPresentation } from '@/hooks/use-group-presentation';
import { getSessionCachedConversation } from '@/lib/conversation/conversation-snapshot-cache';
import { backSafely } from '@/lib/navigation';
import { resolveDisplayName } from '@/lib/nostr/display-name';
import { useActiveAccount } from '@/stores/active-account.store';
import { useOtherConversationUnreadCount } from '@/stores/unread-count.store';
import type { NearbyConnectionStatus } from '@/stores/proximity.store';
import { useTranslation } from 'react-i18next';
import { headerHeight, spacing, uiDensity } from '@/theme';

import { useWallpaperTextShadow } from './use-wallpaper-text-shadow';

const HEADER_AVATAR_INSET = 2;
const HEADER_AVATAR_SIZE = uiDensity.headerActionSize - HEADER_AVATAR_INSET * 2;
// Leave room for the circular outline around the corners of a group avatar cluster.
const HEADER_GROUP_AVATAR_SIZE = uiDensity.headerActionSize - spacing.md;
const HEADER_SIDE_CLEARANCE = spacing.lg + uiDensity.headerActionSize + spacing.xs;

type Props = {
  counterpartyPubkey: string | null;
  conversationKey?: string;
  groupMemberPubkeys?: string[] | null;
  fallbackName?: string;
  /** Optional in-memory picture used instead of a live profile picture. */
  pictureOverride?: string | number | null;
  overWallpaper?: boolean;
  proximityConnectionStatus?: NearbyConnectionStatus;
  proximityNickname?: string | null;
  proximityDisplayName?: string | null;
  identityKind?: 'relay' | 'proximity';
  liveDataEnabled?: boolean;
  detailsEnabled?: boolean;
  /** Fixture-only override for the back badge while live reads are disabled. */
  otherUnreadOverride?: number;
};

export function ChatHeader({
  counterpartyPubkey,
  conversationKey,
  groupMemberPubkeys,
  fallbackName,
  pictureOverride,
  overWallpaper = false,
  proximityConnectionStatus,
  proximityNickname,
  proximityDisplayName,
  identityKind = 'relay',
  liveDataEnabled = true,
  detailsEnabled = true,
  otherUnreadOverride,
}: Props) {
  const { start, end, top, bottom } = useHeaderLayout();
  const rail = useSystemRail();
  const titleShadow = useWallpaperTextShadow(overWallpaper);
  const { t } = useTranslation();
  const [backWidth, setBackWidth] = useState(0);
  const accountPubkey = useActiveAccount((s) => s.activePubkey) ?? '';
  const isGroup = Array.isArray(groupMemberPubkeys);
  const groupPresentation = useGroupPresentation(
    accountPubkey,
    fallbackName,
    groupMemberPubkeys,
    liveDataEnabled && isGroup,
  );
  const isSelf =
    !isGroup &&
    identityKind === 'relay' &&
    !!counterpartyPubkey &&
    counterpartyPubkey === accountPubkey;
  const relayPubkey = identityKind === 'relay' ? counterpartyPubkey : null;
  const profile = useProfile(relayPubkey, liveDataEnabled);
  // Private petname (1:1 alias) wins over the published name, like everywhere else.
  const contact = useContact(accountPubkey, relayPubkey ?? '', liveDataEnabled);
  // Until the active aggregate catches up, the cached row can remove this chat
  // from the published inbox count without waiting for profile data.
  const conversationSnapshot = getSessionCachedConversation(accountPubkey, conversationKey ?? '');
  const otherUnread = useOtherConversationUnreadCount(
    accountPubkey,
    otherUnreadOverride === undefined ? conversationKey : undefined,
    conversationSnapshot,
  );

  const name = isGroup
    ? groupPresentation.title
    : isSelf
      ? t('conversations.note_to_self')
      : resolveDisplayName(
          counterpartyPubkey ?? '',
          identityKind === 'relay'
            ? { petname: contact?.petname, displayName: profile?.displayName, name: profile?.name }
            : {
                petname: proximityNickname,
                displayName: proximityDisplayName,
              },
          fallbackName || undefined,
        );

  function openDetails() {
    if (isGroup && conversationKey) {
      router.push(`/group/${encodeURIComponent(conversationKey)}`);
      return;
    }
    if (!counterpartyPubkey) return;
    if (identityKind === 'proximity') {
      router.push({
        pathname: '/nearby-contact/[pubkey]',
        params: { pubkey: counterpartyPubkey, name },
      });
      return;
    }
    // `chat=1` marks the conversation context, so even note-to-self lands on
    // the conversation-detail peer view (search / media …) rather than the
    // own-profile edit hub.
    router.push(`/profile/${encodeURIComponent(counterpartyPubkey)}?chat=1`);
  }

  const height = headerHeight + top + bottom;
  const canOpenDetails = detailsEnabled && (isGroup ? !!conversationKey : !!counterpartyPubkey);
  const titleSideClearance = Math.max(
    end + HEADER_SIDE_CLEARANCE,
    start + backWidth + spacing.lg + spacing.xs,
  );

  return (
    <View style={[styles.header, { height }]}>
      <ChromeBackdrop scrollbarOcclusion="top" floatingFadeHeight={height} />

      {rail ? (
        <SystemRail onBack={backSafely} unread={otherUnreadOverride ?? otherUnread} />
      ) : (
        <View
          style={[styles.backSlot, { top, bottom, start: spacing.lg + start }]}
          onLayout={({ nativeEvent: { layout } }) => setBackWidth(layout.width)}
        >
          <HeaderBackButton onBack={backSafely} unreadCount={otherUnreadOverride ?? otherUnread} />
        </View>
      )}

      <View
        style={[
          styles.titleSlot,
          { top, bottom, start: titleSideClearance, end: titleSideClearance },
        ]}
      >
        <InteractivePressable
          accessibilityRole={canOpenDetails ? 'button' : undefined}
          onPress={canOpenDetails ? openDetails : undefined}
          disabled={!canOpenDetails}
          style={styles.title}
        >
          <View style={styles.titleRow}>
            <AppText
              variant="subtitle"
              weight="semibold"
              align="center"
              numberOfLines={1}
              style={[styles.titleName, titleShadow]}
            >
              {name}
            </AppText>
            {isSelf ? <SelfBadge iconOnly /> : null}
          </View>
          {proximityConnectionStatus ? (
            <AppText
              variant="caption"
              tone={proximityConnectionStatus === 'connected' ? 'success' : 'muted'}
              align="center"
              numberOfLines={1}
              style={[styles.titleLine, titleShadow]}
            >
              {proximityConnectionStatus === 'connected'
                ? t('nearby.list_connected')
                : proximityConnectionStatus === 'connecting'
                  ? t('nearby.connecting')
                  : t('nearby.disconnected')}
            </AppText>
          ) : null}
        </InteractivePressable>
      </View>

      <View style={[styles.avatarSlot, { top, bottom, end: spacing.lg + end }]}>
        <InteractivePressable
          accessibilityRole={canOpenDetails ? 'button' : undefined}
          accessibilityLabel={
            canOpenDetails ? t(isGroup ? 'group.info_title' : 'chat.view_profile') : undefined
          }
          onPress={canOpenDetails ? openDetails : undefined}
          disabled={!canOpenDetails}
          style={styles.avatarButton}
        >
          <FloatingMaterial />
          {isGroup ? (
            <GroupAvatar
              members={groupPresentation.avatarMembers}
              size={HEADER_GROUP_AVATAR_SIZE}
            />
          ) : isSelf ? (
            <NoteToSelfAvatar size={HEADER_AVATAR_SIZE} />
          ) : (
            <Avatar
              pubkey={counterpartyPubkey ?? '0'.repeat(64)}
              picture={pictureOverride ?? profile?.picture}
              name={name}
              size={HEADER_AVATAR_SIZE}
            />
          )}
        </InteractivePressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    position: 'absolute',
    top: 0,
    start: 0,
    end: 0,
    zIndex: 1,
    pointerEvents: 'box-none',
  },
  titleSlot: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'box-none',
  },
  title: {
    maxWidth: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: uiDensity.headerActionSize,
    gap: 2,
  },
  titleLine: {
    maxWidth: '100%',
  },
  titleRow: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  titleName: {
    minWidth: 0,
    flexShrink: 1,
  },
  avatarSlot: {
    position: 'absolute',
    justifyContent: 'center',
    pointerEvents: 'box-none',
  },
  avatarButton: {
    width: uiDensity.headerActionSize,
    height: uiDensity.headerActionSize,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backSlot: {
    position: 'absolute',
    justifyContent: 'center',
    pointerEvents: 'box-none',
  },
});

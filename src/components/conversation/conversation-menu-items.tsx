import { ChatRoundDots as MessageCircleMore } from '@solar-icons/react-native/category/messages/Linear/ChatRoundDots';
import { ChatRound as MessageCircle } from '@solar-icons/react-native/category/messages/Linear/ChatRound';
import { Bell } from '@solar-icons/react-native/category/notifications/Linear/Bell';
import { BellOff } from '@solar-icons/react-native/category/notifications/Linear/BellOff';
import { Pin } from '@solar-icons/react-native/category/ui/Linear/Pin';
import { TrashBinTrash as Trash2 } from '@solar-icons/react-native/category/ui/Linear/TrashBinTrash';
import type { TFunction } from 'i18next';

import { HEADER_ACTION_MENU_ICON_SIZE as MENU_ICON_SIZE } from '@/components/common/HeaderActionMenu';
import type { HeaderActionMenuButtonItem } from '@/components/common/HeaderActionMenuButton';
import { platform } from '@/platform';
import type { ThemeColors } from '@/theme';

type ConversationMenuOptions = {
  unread: boolean;
  pinned: boolean;
  muted: boolean;
  onToggleUnread?: () => void;
  onTogglePin?: () => void;
  onToggleMute?: () => void;
  onDelete?: () => void;
};

export function conversationMenuItems(
  t: TFunction,
  c: ThemeColors,
  { unread, pinned, muted, onToggleUnread, onTogglePin, onToggleMute, onDelete }: ConversationMenuOptions,
): HeaderActionMenuButtonItem[] {
  const contextMenuItems: HeaderActionMenuButtonItem[] = [];
  if (onToggleUnread) {
    contextMenuItems.push({
      key: 'unread',
      systemImage: unread ? 'bubble.left' : 'bubble.left.fill',
      title: t(unread ? 'conversations.read' : 'conversations.unread'),
      icon: unread ? (
        <MessageCircle size={MENU_ICON_SIZE} color={c.text} />
      ) : (
        <MessageCircleMore size={MENU_ICON_SIZE} color={c.text} />
      ),
      onPress: onToggleUnread,
    });
  }
  if (onTogglePin) {
    contextMenuItems.push({
      key: 'pin',
      systemImage: pinned ? 'pin.fill' : 'pin',
      title: t(pinned ? 'conversations.unpin' : 'conversations.pin'),
      icon: (
        <Pin
          size={MENU_ICON_SIZE}
          color={c.text}
          fill={pinned ? c.text : 'transparent'}
        />
      ),
      onPress: onTogglePin,
    });
  }
  if (onToggleMute) contextMenuItems.push(muteConversationItem(t, c, muted, onToggleMute));
  if (onDelete) contextMenuItems.push(deleteConversationItem(t, c, onDelete));

  return contextMenuItems;
}

export function muteConversationItem(
  t: TFunction,
  c: ThemeColors,
  muted: boolean,
  onPress?: () => void,
): HeaderActionMenuButtonItem {
  return {
    key: 'mute',
    systemImage: muted ? 'bell' : 'bell.slash',
    title: t(muted ? 'conversations.unmute' : 'conversations.mute'),
    icon: muted ? (
      <Bell size={MENU_ICON_SIZE} color={c.text} />
    ) : (
      <BellOff size={MENU_ICON_SIZE} color={c.text} />
    ),
    disabled: onPress === undefined,
    onPress: () => onPress?.(),
  };
}

export function deleteConversationItem(
  t: TFunction,
  c: ThemeColors,
  onDelete?: () => void,
): HeaderActionMenuButtonItem {
  return {
    key: 'delete',
    systemImage: 'trash',
    title: t('conversations.delete'),
    icon: <Trash2 size={MENU_ICON_SIZE} color={c.danger} />,
    tone: 'danger',
    separatorBefore: true,
    disabled: onDelete === undefined,
    onPress: () => {
      if (!onDelete) return;
      void platform.confirmationDialog
        .confirm({
          title: t('conversations.delete_title'),
          message: t('conversations.delete_message'),
          cancelLabel: t('common.cancel'),
          confirmLabel: t('conversations.delete'),
          destructive: true,
        })
        .then((confirmed) => {
          if (confirmed) onDelete();
        });
    },
  };
}

import { renderPageScroll } from '@/components/common/PageScrollView';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppScreen } from '@/components/common/AppScreen';
import {
  ConversationsHeader,
  useConversationsHeaderClearance,
} from '@/components/conversation/ConversationsHeader';
import { ConversationListItem } from '@/components/conversation/ConversationListItem';
import { usePrimaryPaneNavigation } from '@/components/navigation/primary-pane-navigation';
import { getTabBarBottomClearance } from '@/lib/layout/bottom-chrome';
import { useWidePaneSelection } from '@/hooks/use-wide-pane-selection';
import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';

import {
  buildScreenshotConversations,
  type ScreenshotConversation,
} from './screenshot-preview-data';

export function ScreenshotConversations() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const { open, wide } = usePrimaryPaneNavigation();
  const { conversationKey } = useWidePaneSelection();
  const markConversationRead = useScreenshotPreviewStore((state) => state.markConversationRead);
  const readConversationIds = useScreenshotPreviewStore((state) => state.readConversationIds);
  const timelineAnchorMs = useScreenshotPreviewStore((state) => state.timelineAnchorMs);
  const conversations = useMemo(
    () => buildScreenshotConversations(timelineAnchorMs),
    [timelineAnchorMs],
  );
  const topClearance = useConversationsHeaderClearance();
  const bottomClearance = getTabBarBottomClearance(insets.bottom);
  const openConversation = useCallback(
    (item: ScreenshotConversation) => {
      markConversationRead(item.id, item.unread);
      open(`/chat/${item.pubkey}?preview=${item.id}`);
    },
    [markConversationRead, open],
  );

  return (
    <AppScreen
      edges={[]}
      floatingHeader={
        <ConversationsHeader
          title={t('tabs.conversations')}
          onSearch={NOOP}
          onNearby={() => open('/nearby')}
          actions={[
            {
              key: 'new-chat',
              title: t('conversations.new_chat_action'),
              icon: null,
              systemImage: 'square.and.pencil',
              onPress: NOOP,
            },
          ]}
        />
      }
    >
      <FlatList
        renderScrollComponent={renderPageScroll}
        data={conversations}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingBottom: bottomClearance }}
        ListHeaderComponent={<View style={{ height: topClearance }} />}
        renderItem={({ item }) => (
          <ConversationListItem
            conversationKey={item.pubkey}
            counterpartyPubkey={item.pubkey}
            conversationName={item.name}
            conversationPicture={item.picture}
            lastMessagePreview={item.preview}
            updatedAt={item.lastMessageAt}
            unreadCount={readConversationIds[item.id] ? 0 : item.unread}
            muted={false}
            active={wide && conversationKey === item.pubkey}
            showPressedFill={!wide}
            liveDataEnabled={false}
            onPress={() => openConversation(item)}
            onToggleMute={NOOP}
            onDelete={NOOP}
          />
        )}
      />
    </AppScreen>
  );
}

const NOOP = () => {};

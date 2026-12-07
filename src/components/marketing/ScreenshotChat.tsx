import { useAssets } from 'expo-asset';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatHeader } from '@/components/chat/ChatHeader';
import { ChatFileDropZone } from '@/components/chat/ChatFileDropZone';
import { ChatInput } from '@/components/chat/ChatInput';
import { MessageList } from '@/components/chat/MessageList';
import {
  ChatComposerPanelDismissOverlay,
  ChatComposerPanelProvider,
} from '@/components/chat/chat-composer-panel-context';
import { AppScreen } from '@/components/common/AppScreen';
import { EdgeFade } from '@/components/common/EdgeFade';
import type { messages as messagesSchema } from '@/db/schema';
import type { Rumor } from '@/db/schema/types';
import { conversationAttachmentSources } from '@/lib/conversation/capabilities';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { buildFileTags } from '@/lib/nostr/file-tags';
import type { ReactionAggregate } from '@/lib/nostr/reactions';
import { useActiveAccount } from '@/stores/active-account.store';
import { useScreenshotPreviewStore } from '@/stores/screenshot-preview.store';
import { bottomBarHeight, headerHeight, spacing, useThemeColors } from '@/theme';

import { ScreenshotAttachmentContext } from './screenshot-attachment-context';
import {
  getScreenshotConversation,
  SCREENSHOT_DOCUMENT_URL,
  SCREENSHOT_PHOTO_URL,
  SCREENSHOT_UNREAD_COUNT,
  type ScreenshotConversation,
} from './screenshot-preview-data';

type MessageRow = typeof messagesSchema.$inferSelect;

const ATTACHMENT_SOURCES = conversationAttachmentSources(false);
const EMPTY_OBJECT = {};
const EMPTY_ARRAY: never[] = [];
const NOOP = () => {};

function sampleReaction(emoji: string, selfReacted = false): ReactionAggregate {
  return {
    emoji, count: 1, customEmoji: null, selfReacted,
    selfReactionId: selfReacted ? `fixture:${emoji}` : null,
  };
}

const replyReactions = {
  'sophie:9': [sampleReaction('😊')],
  'sophie:13': [sampleReaction('🙌')],
  'sophie:16': [sampleReaction('❤️', true)],
};

const replyTargets: Readonly<Record<string, string>> = { '7': '6', '11': '10', '15': '12' };
const attachmentFixtures = new Map([
  [SCREENSHOT_PHOTO_URL, { name: 'Lakeside.jpg', mime: 'image/jpeg', dim: '1000x750', plainSize: 373164, suffix: 'b' }],
  [SCREENSHOT_DOCUMENT_URL, { name: 'Weekend itinerary.txt', mime: 'text/plain', dim: undefined, plainSize: 168, suffix: 'c' }],
]);

function clockMinutes(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

function buildMessages(
  accountPubkey: string,
  conversation: ScreenshotConversation,
): MessageRow[] {
  const newest = conversation.messages[conversation.messages.length - 1];
  const newestClockMinutes = clockMinutes(newest.time);
  return conversation.messages.map((message, index) => {
    const createdAt =
      conversation.lastMessageAt - (newestClockMinutes - clockMinutes(message.time)) * 60;
    const senderPubkey = message.own ? accountPubkey : conversation.pubkey;
    const id = `${conversation.id}:${message.id}`;
    const attachment = attachmentFixtures.get(message.body);
    const tags = attachment ? buildFileTags({
      url: message.body,
      name: attachment.name,
      mime: attachment.mime,
      dim: attachment.dim,
      plainSize: attachment.plainSize,
      cipherSha256Hex: attachment.suffix.repeat(64),
      decryptionKeyHex: '0'.repeat(64),
      decryptionNonceHex: '0'.repeat(24),
    }) : [];
    const kind = attachment ? 15 : 14;
    const replyTarget = conversation.id === 'sophie' ? replyTargets[message.id] : undefined;
    const rumor: Rumor = {
      id,
      pubkey: senderPubkey,
      created_at: createdAt,
      kind,
      tags,
      content: message.body,
    };
    return {
      accountPubkey,
      deleted: false, disappearAfterSeconds: null, expiresAt: null,
      id,
      conversationKey: conversation.pubkey,
      senderPubkey,
      kind,
      content: message.body,
      createdAt,
      orderAt: createdAt * 1000 + index,
      replyToId: replyTarget ? `${conversation.id}:${replyTarget}` : null,
      subject: null,
      tags,
      rumor,
      deliveryStatus: message.own ? 'sent' : null,
      deliveryError: null,
      sourceRelays: message.own ? null : [],
    };
  });
}

/** The production chat surface driven by in-memory promotional fixture rows. */
export function ScreenshotChat({ previewId }: { previewId: string | undefined }) {
  const accountPubkey = useActiveAccount((state) => state.activePubkey) ?? '';
  const readUnreadCount = useScreenshotPreviewStore((state) => state.readUnreadCount);
  const timelineAnchorMs = useScreenshotPreviewStore((state) => state.timelineAnchorMs);
  const insets = useSafeAreaInsets();
  const colors = useThemeColors();
  const conversation = getScreenshotConversation(previewId, timelineAnchorMs);
  const messages = useMemo(
    () => buildMessages(accountPubkey, conversation),
    [accountPubkey, conversation],
  );
  const [artwork] = useAssets(require('../../../assets/images/marketing/attachments/lakeside.jpg'));
  const photo = artwork?.[0];
  const attachmentUris = useMemo(() => new Map<string, string | null>([
    [SCREENSHOT_PHOTO_URL, photo?.localUri ?? photo?.uri ?? null],
    [SCREENSHOT_DOCUMENT_URL, null],
  ]), [photo]);
  const topInset = headerHeight + insets.top;
  const bottomInset = bottomBarHeight + getComposerBottomInset(insets.bottom);

  return (
    <ScreenshotAttachmentContext.Provider value={attachmentUris}>
      <AppScreen edges={[]}>
        <ChatFileDropZone enabled={false} onDropFiles={NOOP}>
          <ChatComposerPanelProvider>
            <View style={{ flex: 1 }}>
              <View style={{ flex: 1, marginTop: topInset + spacing.xs, overflow: 'hidden' }}>
                <MessageList
                  messages={messages}
                  pendingAttachments={EMPTY_ARRAY}
                  pendingTailVersion={0}
                  pendingFailureVersion={0}
                  accountPubkey={accountPubkey}
                  conversationKey={conversation.pubkey}
                  peerDisplayName={conversation.name}
                  remoteContentMode="auto"
                  reactionsByMessageId={conversation.id === 'sophie' ? replyReactions : EMPTY_OBJECT}
                  presentationsByMessageId={EMPTY_OBJECT}
                  bubbleRenderItemsById={EMPTY_OBJECT}
                  deliveriesByMessageId={EMPTY_OBJECT}
                  referencedById={EMPTY_OBJECT}
                  onLoadOlder={NOOP}
                  onLoadNewer={NOOP}
                  hasMore={false}
                  loadingOlder={false}
                  loadingNewer={false}
                  hasMoreNewer={false}
                  oldestBoundary={null}
                  tailJumpVersion={0}
                  anchored={false}
                  windowLoaded
                  onFocusAnchor={NOOP}
                  onJumpToTail={NOOP}
                  onLongPress={NOOP}
                  onLongPressPending={NOOP}
                  onTapReaction={NOOP}
                  onRetryPending={NOOP}
                  onStopPending={NOOP}
                  onCancelPending={NOOP}
                  bottomInset={bottomInset}
                  topInset={spacing.sm}
                  liveDataEnabled={false}
                  interactive={false}
                />
                <EdgeFade edge="top" color={colors.background} height={spacing.sm} />
                <ChatComposerPanelDismissOverlay />
              </View>
            </View>
            <ChatInput
              liveDataEnabled={false}
              attachmentSources={ATTACHMENT_SOURCES}
              onSend={NOOP}
              onPickAttachment={NOOP}
              onSendVoice={NOOP}
            />
          </ChatComposerPanelProvider>
          <ChatHeader
            counterpartyPubkey={conversation.pubkey}
            fallbackName={conversation.name}
            pictureOverride={conversation.picture}
            liveDataEnabled={false}
            detailsEnabled={false}
            otherUnreadOverride={Math.max(0, SCREENSHOT_UNREAD_COUNT - readUnreadCount)}
          />
        </ChatFileDropZone>
      </AppScreen>
    </ScreenshotAttachmentContext.Provider>
  );
}

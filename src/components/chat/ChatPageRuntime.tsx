import { messageExpirationTag } from '@/lib/nostr/disappearing-message';
import { useMessageExpirySettings } from '@/hooks/use-message-expiry-settings';
import {
  DEFAULT_MESSAGE_EXPIRY_SLOT,
  messageExpiryDuration,
} from '@/services/conversation/message-expiry-preference';
import type { CommandContext } from '@/lib/nostr/commands';
import { BlurTargetView } from 'expo-blur';
import * as DocumentPicker from 'expo-document-picker';
import { Image as ExpoImage } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { Reply } from '@solar-icons/react-native/category/arrows-action/Linear/Reply';
import RotateCw from 'lucide-react-native/icons/rotate-cw';
import Trash2 from 'lucide-react-native/icons/trash-2';
import { DownloadMinimalistic as Download } from '@solar-icons/react-native/category/arrows-action/Linear/DownloadMinimalistic';
import { Forward } from '@solar-icons/react-native/category/arrows-action/Linear/Forward';
import { Copy } from '@solar-icons/react-native/category/ui/Linear/Copy';
import { InfoCircle as Info } from '@solar-icons/react-native/category/ui/Linear/InfoCircle';
import { ChecklistMinimalistic as ListChecks } from '@solar-icons/react-native/category/list/Linear/ChecklistMinimalistic';
import { StickerSmileCircle2 as SmilePlus } from '@solar-icons/react-native/category/faces/Linear/StickerSmileCircle2';
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSharedValue, type SharedValue } from 'react-native-reanimated';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ComposerInsets } from './composer-panel-scheduling';

import { bottomBarHeight, headerHeight, useThemeColors } from '@/theme';
import { AppScreen } from '@/components/common/AppScreen';
import { ChromeBlurTarget, supportsChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { ActionRow } from '@/components/common/ActionRow';
import { AppText } from '@/components/common/AppText';
import { BottomSheet } from '@/components/common/BottomSheet';
import { DeleteForEveryoneRow } from '@/components/chat/DeleteForEveryoneRow';
import { getPTags } from '@/lib/nostr/tags';
import { parseGroupAction } from '@/lib/nostr/group-messaging';
import { ChatWallpaper } from '@/components/chat/chat-wallpaper';
import { PhotoCaptureModal } from '@/components/common/PhotoCaptureModal';
import type { AttachmentSource } from '@/components/chat/AttachmentPanel';
import {
  AttachmentSendConfirmation,
  type AttachmentConfirmationFile,
  type PickedAttachment,
} from '@/components/chat/AttachmentSendConfirmation';
import { ChatFileDropZone } from '@/components/chat/ChatFileDropZone';
import { ChatComposerGate } from '@/components/chat/ChatComposerGate';
import { ChatBlockedNotice } from '@/components/chat/ChatBlockedNotice';
import { ChatContactPrompt, contactPromptMinHeight } from '@/components/chat/ChatContactPrompt';
import { ChatHeader } from '@/components/chat/ChatHeader';
import { ChatInput } from '@/components/chat/ChatInput';
import { ForwardConversationBanner } from '@/components/chat/ForwardConversationBanner';
import { NearbyReconnectNotice } from '@/components/chat/NearbyReconnectNotice';
import {
  ChatComposerPanelBackHandler,
  ChatComposerPanelDismissOverlay,
  ChatComposerPanelProvider,
} from '@/components/chat/chat-composer-panel-context';
import { ChatSelectionCancelHandler } from '@/components/chat/chat-selection-cancel-handler';
import { SelectionActionBar } from '@/components/chat/SelectionActionBar';
import { SelectionHeader } from '@/components/chat/SelectionHeader';
import type { VoicePayload } from '@/components/chat/VoiceRecorderBar';
import { MessageDetailSheet } from '@/components/chat/MessageDetailSheet';
import { ForwardPreview } from '@/components/share/ForwardPreview';
import { ShareConfirmSheet } from '@/components/share/ShareConfirmSheet';
import { DmUnsupportedSheet } from '@/components/chat/DmUnsupportedSheet';
import {
  MESSAGE_ACTION_MENU_ICON_SIZE,
  MessageActionMenu,
  type LiftedBubble,
  type MessageMenuAction,
} from '@/components/chat/MessageActionMenu';
import type { BubbleRect } from '@/components/chat/MessageBubble';
import { resolveMessageContentViewport } from '@/components/chat/message-action-menu-placement';
import {
  EmojiPickerSheet,
  type EmojiPickerPopoverAnchor,
} from '@/components/chat/EmojiPickerSheet';
import { MessageList, type MessageListHandle } from '@/components/chat/MessageList';
import { AddEmojiToPackSheet } from '@/components/emoji/AddEmojiToPackSheet';
import { NearbyOutgoingRequestSheet } from '@/components/proximity/nearby-outgoing-request-sheet';
import type { messages as messagesSchema } from '@/db/schema';
import { useConversation } from '@/hooks/use-conversations';
import { useDmSupport } from '@/hooks/use-dm-support';
import { useMessages } from '@/hooks/use-messages';
import { useIsBlocked } from '@/hooks/use-blocked';
import {
  getSessionCachedContact,
  getSessionCachedContactStatus,
  useContact,
  useIsContact,
} from '@/hooks/use-contacts';
import { getSessionCachedProfile, useProfile } from '@/hooks/use-profile';
import { getSessionCachedConversation } from '@/lib/conversation/conversation-snapshot-cache';
import { useProximityIdentity, useProximityPeer } from '@/hooks/use-proximity';
import { useCustomEmojis } from '@/hooks/use-custom-emojis';
import { useWallets } from '@/hooks/use-wallets';
import { useClipboard } from '@/hooks/use-clipboard';
import type { ImageSendQuality } from '@/lib/attachments/image-quality';
import {
  resolveChatComposerGate,
  type ChatComposerGateStatus,
} from '@/lib/chat/chat-composer-gate';
import { IS_ELECTRON, IS_IOS } from '@/lib/platform';
import {
  parseConversationRouteParams,
  routeHexIdParam,
  routeOpaqueIdParam,
} from '@/lib/navigation/route-params';
import { getComposerBottomInset } from '@/lib/layout/bottom-chrome';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import { shortCustomEmojiMessage } from '@/lib/emoji/custom-message';
import type { ReactionAggregate } from '@/lib/nostr/reactions';
import { quickReactionKey, type QuickReaction } from '@/lib/nostr/quick-reaction';
import { withMessageOrderTag } from '@/lib/nostr/message-order';
import { attachmentLabel } from '@/lib/nostr/attachment-label';
import { discardTemporaryComposerFiles, type ComposerFile } from '@/lib/attachments/composer-file';
import { findFileMeta, type FileAttachmentMeta } from '@/lib/nostr/file-tags';
import {
  buildEmojiTag,
  customEmojisFromMessageTags,
  type CustomEmoji,
} from '@/lib/nostr/custom-emoji';
import { copyAttachment, copyLocalAttachment } from '@/services/files/attachment-copy.service';
import type { MessageDelivery } from '@/stores/delivery-status.store';
import {
  attachmentTransferKey,
  attachmentTransferStore,
} from '@/services/files/attachment-transfer-state';
import {
  saveAttachment,
  saveLocalAttachment,
  type SaveResult,
} from '@/services/files/media-save.service';
import { resolveDisplayName, resolveName } from '@/lib/nostr/display-name';
import type { ForwardMessage } from '@/lib/share/forward';
import { shareContactContent } from '@/lib/share/contact-card';
import type { ShareTarget } from '@/lib/share/share-target';
import { conversationRemoteContentMode } from '@/components/chat/remote-content-policy';
import { resolvePeerRelationship, type PeerRelationship } from '@/lib/chat/peer-relationship';
import { reconcileRenderedPendingAttachments } from '@/lib/chat/pending-attachment-cleanup';
import { PendingComposerSends } from '@/lib/chat/pending-composer-sends';
import { platform } from '@/platform';
import { getWarmedMessageTailPresentation } from '@/services/conversation/message-tail-cache';
import { conversationSendService } from '@/services/conversation/conversation-send.service';
import { addContact } from '@/services/contact/contact.service';
import { unreadCountService } from '@/services/conversation/unread-count.service';
import { blockUser, getSessionCachedBlockedStatus, unblockUser } from '@/services/dm/block.service';
import { buildRumor, KIND_CHAT, KIND_FILE } from '@/services/crypto/nip17-gift-wrap';
import { dmService } from '@/services/dm/dm.service';
import { watchReactionPreviewWhileViewing } from '@/services/conversation/reaction-preview.service';
import { nextRumorTimestamp } from '@/services/dm/rumor-clock';
import {
  pendingAttachmentSendService,
  UPLOAD_PREPARING_PERCENT,
} from '@/services/files/pending-attachment-send.service';
import { useActiveAccount } from '@/stores/active-account.store';
import { useComposerFileHandoffStore } from '@/stores/composer-file-handoff.store';
import { useForwardDraftStore } from '@/stores/forward-draft.store';
import {
  newTempId,
  useInFlightAttachmentsFor,
  usePendingAttachmentsStore,
  type PendingAttachment,
} from '@/stores/pending-attachments.store';
import { useReactionPrefsStore } from '@/stores/reaction-prefs.store';
import { proximityService } from '@/services/proximity/proximity.service';
import {
  getCachedProximityPubkey,
  rememberProximityPubkey,
} from '@/services/proximity/proximity-identity.service';
import { useProximityStore, type NearbyConnectionFailure } from '@/stores/proximity.store';
import { showToast } from '@/stores/toast.store';
import { useUnreadIndicatorsEnabled } from '@/stores/unread-count.store';
import {
  conversationAttachmentSources,
  conversationSupportsContent,
} from '@/lib/conversation/capabilities';

const BASE_ATTACHMENT_SOURCES = conversationAttachmentSources(false);

type MessageRow = typeof messagesSchema.$inferSelect;

type ChatComposerModel = {
  groupMembershipPending: boolean;
  attachmentSources: readonly AttachmentSource[];
  supportsVoice: boolean;
  commandContext?: CommandContext;
  replyTo: { senderName: string; contentPreview: string } | null;
  focusRequestVersion: number;
  gateStatus: ChatComposerGateStatus;
};

type ChatComposerController = {
  send: (text: string, customEmojis: CustomEmoji[]) => Promise<void> | void;
  pickAttachment: (source: AttachmentSource) => void;
  sendVoice: (payload: VoicePayload) => void;
  cancelReply: () => void;
  focusReply: () => void;
  openUnsupported: () => void;
};

type ChatComposerBindingProps = {
  controller: ChatComposerController;
  controllerRef: MutableRefObject<ChatComposerController | null>;
  model: ChatComposerModel;
  onModelChange: (model: ChatComposerModel) => void;
  onControllerAttach: (controller: ChatComposerController) => void;
  onControllerDetach: (controller: ChatComposerController) => void;
};

function ChatComposerBinding({
  controller,
  controllerRef,
  model,
  onModelChange,
  onControllerAttach,
  onControllerDetach,
}: ChatComposerBindingProps) {
  useLayoutEffect(() => {
    controllerRef.current = controller;
    onControllerAttach(controller);
    onModelChange(model);
    return () => {
      if (controllerRef.current === controller) controllerRef.current = null;
      onControllerDetach(controller);
    };
  }, [controller, controllerRef, model, onControllerAttach, onControllerDetach, onModelChange]);
  return null;
}

type ChatRelationshipLiveSyncProps = {
  accountPubkey: string;
  peerPubkey: string;
  onChange: (relationship: PeerRelationship) => void;
};

/** Mount the two bounded relationship subscriptions only with the full chat.
 * The native push scene uses memory snapshots exclusively, so query completion
 * cannot schedule extra work during the route animation. */
function ChatRelationshipLiveSync({
  accountPubkey,
  peerPubkey,
  onChange,
}: ChatRelationshipLiveSyncProps) {
  const liveContact = useIsContact(accountPubkey, peerPubkey);
  const liveBlocked = useIsBlocked(accountPubkey, peerPubkey);
  // Cached labels may paint immediately, but new downloads need a current verdict.
  const relationship = resolvePeerRelationship({
    cachedContact: undefined,
    cachedBlocked: undefined,
    liveContact,
    liveBlocked,
  });

  useEffect(() => {
    onChange(relationship);
  }, [onChange, relationship]);

  return null;
}

function singleCustomEmojiFromMessage(message: MessageRow): CustomEmoji | null {
  const tagged = customEmojisFromMessageTags(message.tags);
  if (tagged.length === 0) return null;
  const byShortcode = new Map(
    tagged.map((emoji) => [emoji.shortcode.toLowerCase(), emoji] as const),
  );
  const short = shortCustomEmojiMessage(message.content, byShortcode);
  return short?.length === 1 ? short[0] : null;
}

const ChatBackdropSource = supportsChromeBlurTarget ? BlurTargetView : View;

export default function ChatPageRuntime() {
  const [backdropSource, setBackdropSource] = useState<View | null>(null);
  // Expo BlurView compares the nodes in the previous and next ref objects.
  const blurTarget = useMemo(
    () => (backdropSource ? { current: backdropSource } : undefined),
    [backdropSource],
  );
  const params = useLocalSearchParams<{
    key: string | string[];
    transport?: string | string[];
    name?: string | string[];
    focus?: string | string[];
    from?: string | string[];
  }>();
  const route = parseConversationRouteParams(params);
  const conversationKey = route?.key ?? '';
  const accountPubkey = useActiveAccount((state) => state.activePubkey) ?? '';
  const navigation = useNavigation();
  const focused = useIsFocused();
  const { width, height } = useWindowDimensions();
  const wide = isWideLayoutSize(width, height);
  // The custom wide navigator renders only the active detail descriptor, but
  // React Navigation can report that descriptor as unfocused while the nested
  // primary tabs retain focus. A rendered wide detail is therefore active even
  // when useIsFocused() is false; otherwise chat data stops at the 15-row warm
  // cache until the window collapses back to the native stack.
  const routeActive = focused || wide;
  const insets = useSafeAreaInsets();
  const composerInset = useSharedValue(0);
  const settledComposerInset = useSharedValue(0);
  const composerRowExtra = useSharedValue(0);
  const composerOcclusionExtra = useSharedValue(0);
  const composerInsets = useMemo<ComposerInsets>(
    () => ({
      live: composerInset,
      settled: settledComposerInset,
      rowExtra: composerRowExtra,
      inline: IS_ELECTRON,
    }),
    [composerInset, settledComposerInset, composerRowExtra],
  );
  const { t } = useTranslation();
  const unreadIndicatorsEnabled = useUnreadIndicatorsEnabled();
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const exitSelection = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);
  const matchingFileHandoff = useComposerFileHandoffStore((state) => {
    const handoff = state.handoff;
    return handoff?.accountPubkey === accountPubkey && handoff.conversationKey === conversationKey
      ? handoff
      : null;
  });
  const discardFileHandoff = useComposerFileHandoffStore((state) => state.discard);
  const [composerFileState, setComposerFileState] = useState<{
    conversationKey: string;
    files: ComposerFile[];
  }>(() => ({ conversationKey, files: [] }));
  const localComposerFiles =
    composerFileState.conversationKey === conversationKey ? composerFileState.files : [];
  const composerFiles =
    localComposerFiles.length > 0 ? localComposerFiles : (matchingFileHandoff?.files ?? []);
  const setComposerFiles = useCallback<Dispatch<SetStateAction<ComposerFile[]>>>(
    (next) => {
      if (matchingFileHandoff) discardFileHandoff(matchingFileHandoff.id);
      setComposerFileState((current) => {
        const currentFiles =
          current.conversationKey === conversationKey && current.files.length > 0
            ? current.files
            : (matchingFileHandoff?.files ?? []);
        const files = typeof next === 'function' ? next(currentFiles) : next;
        return { conversationKey, files };
      });
    },
    [conversationKey, discardFileHandoff, matchingFileHandoff],
  );
  const [fileDropState, setFileDropState] = useState<{
    conversationKey: string;
    enabled: boolean;
  }>(() => ({ conversationKey, enabled: false }));
  const fileDropEnabled =
    fileDropState.conversationKey === conversationKey && fileDropState.enabled;
  const setFileDropEnabled = useCallback(
    (enabled: boolean) => {
      setFileDropState((current) =>
        current.conversationKey === conversationKey && current.enabled === enabled
          ? current
          : { conversationKey, enabled },
      );
    },
    [conversationKey],
  );
  const isProximity = route?.transport === 'proximity';
  const composerControllerRef = useRef<ChatComposerController | null>(null);
  const pendingComposerSends = useMemo(
    () => new PendingComposerSends(`${accountPubkey}:${conversationKey}`),
    [accountPubkey, conversationKey],
  );
  const [composerModel, setComposerModel] = useState<ChatComposerModel>(() => ({
    groupMembershipPending: !isProximity && conversationKey.startsWith('group:'),
    attachmentSources: BASE_ATTACHMENT_SOURCES,
    supportsVoice: conversationSupportsContent('audio'),
    replyTo: null,
    focusRequestVersion: 0,
    gateStatus: null,
  }));
  const [messageRuntimeReady, setMessageRuntimeReady] = useState(
    () =>
      IS_ELECTRON &&
      routeHexIdParam(params.focus) === null &&
      (getWarmedMessageTailPresentation(accountPubkey, conversationKey)?.messagesAscending.length ??
        0) > 0,
  );
  const { gateStatus: composerGateStatus } = composerModel;
  const composerChecking = composerGateStatus === 'checking';
  useEffect(() => {
    if (messageRuntimeReady) return;
    if (!IS_ELECTRON) {
      // Give the native stack the chat shell before mounting the message list.
      // The list can render during the push without competing with its start.
      const frame = requestAnimationFrame(() => setMessageRuntimeReady(true));
      return () => cancelAnimationFrame(frame);
    }
    const timer = setTimeout(() => setMessageRuntimeReady(true), 0);
    return () => clearTimeout(timer);
  }, [messageRuntimeReady]);
  const handleComposerModelChange = useCallback((next: ChatComposerModel) => {
    setComposerModel((current) => {
      const sameReply =
        current.replyTo === next.replyTo ||
        (current.replyTo !== null &&
          next.replyTo !== null &&
          current.replyTo.senderName === next.replyTo.senderName &&
          current.replyTo.contentPreview === next.replyTo.contentPreview);
      const sameSources =
        current.attachmentSources.length === next.attachmentSources.length &&
        current.attachmentSources.every(
          (source, index) => source === next.attachmentSources[index],
        );
      return current.groupMembershipPending === next.groupMembershipPending &&
        current.supportsVoice === next.supportsVoice &&
        current.focusRequestVersion === next.focusRequestVersion &&
        current.gateStatus === next.gateStatus &&
        sameReply &&
        sameSources
        ? current
        : next;
    });
  }, []);
  const sendFromComposer = useCallback(
    (text: string, customEmojis: CustomEmoji[]) => {
      // Sending is stronger intent than the opening deferral. Mount
      // the message viewport in this event's render so the queued controller can
      // create its optimistic row before the cleared composer frame is painted.
      setMessageRuntimeReady(true);
      return pendingComposerSends.send(text, customEmojis);
    },
    [pendingComposerSends],
  );
  const attachComposerController = useCallback(
    (controller: ChatComposerController) => {
      pendingComposerSends.attach(controller.send);
    },
    [pendingComposerSends],
  );
  const detachComposerController = useCallback(
    (controller: ChatComposerController) => {
      pendingComposerSends.detach(controller.send);
    },
    [pendingComposerSends],
  );
  useEffect(
    () => () => {
      pendingComposerSends.cancel(new Error('The chat closed before the message could be sent.'));
    },
    [pendingComposerSends],
  );
  const pickFromComposer = useCallback((source: AttachmentSource) => {
    composerControllerRef.current?.pickAttachment(source);
  }, []);
  const sendVoiceFromComposer = useCallback((payload: VoicePayload) => {
    composerControllerRef.current?.sendVoice(payload);
  }, []);
  const cancelComposerReply = useCallback(() => {
    composerControllerRef.current?.cancelReply();
  }, []);
  const focusComposerReply = useCallback(() => {
    composerControllerRef.current?.focusReply();
  }, []);
  const openComposerGateDetails = useCallback(() => {
    composerControllerRef.current?.openUnsupported();
  }, []);
  const peerPubkey =
    !isProximity && conversationKey && !conversationKey.startsWith('group:') ? conversationKey : '';
  const commandContext = useMemo(() => {
    const context = composerModel.commandContext;
    if (
      context?.pubkey === accountPubkey &&
      context.tags.some((tag) => tag[0] === 'p' && tag[1] === peerPubkey)
    )
      return context;
    return peerPubkey && accountPubkey
      ? {
          pubkey: accountPubkey,
          kind: 14,
          tags: [['p', peerPubkey]],
        }
      : undefined;
  }, [accountPubkey, peerPubkey, composerModel.commandContext]);
  const isRelationshipEligible = !!peerPubkey && peerPubkey !== accountPubkey;
  const relationshipKey = `${accountPubkey}:${peerPubkey}`;
  const cachedContact = isRelationshipEligible
    ? getSessionCachedContactStatus(accountPubkey, peerPubkey)
    : undefined;
  const cachedBlocked = isRelationshipEligible
    ? getSessionCachedBlockedStatus(accountPubkey, peerPubkey)
    : undefined;
  const cachedRelationship = isRelationshipEligible
    ? resolvePeerRelationship({
        cachedContact,
        cachedBlocked,
        liveContact: undefined,
        liveBlocked: undefined,
      })
    : 'unknown';
  const [liveRelationship, setLiveRelationship] = useState<{
    key: string;
    value: PeerRelationship;
  } | null>(null);
  const [optimisticRelationship, setOptimisticRelationship] = useState<{
    key: string;
    value: PeerRelationship;
  } | null>(null);
  const relationship =
    optimisticRelationship?.key === relationshipKey
      ? optimisticRelationship.value
      : liveRelationship?.key === relationshipKey && liveRelationship.value !== 'unknown'
        ? liveRelationship.value
        : cachedRelationship;
  const relationshipBarVisible = relationship === 'stranger' || relationship === 'blocked';
  const titleClearance = headerHeight + insets.top;
  const topNoticeRef = useRef<View>(null);
  const [contactPromptHeight, setContactPromptHeight] = useState(contactPromptMinHeight);
  const graduatedHereRef = useRef(false);
  const relationshipMutationRef = useRef(0);
  // The real cached chat chrome is interactive from the first runtime commit.
  // Live subscriptions and secondary local reads join only after the native
  // push, so they cannot compete with its frames. The two indexed Nearby
  // ownership reads are the exception: they start immediately but do not block
  // the optimistic composer. Anchored opens also enable live data immediately.
  const [liveDataReady, setLiveDataReady] = useState(routeHexIdParam(params.focus) !== null);
  const [secondaryDataReady, setSecondaryDataReady] = useState(false);
  const cachedShellConversation = getSessionCachedConversation(accountPubkey, conversationKey);
  const { conversation: liveShellConversation, loaded: shellConversationLoaded } = useConversation(
    accountPubkey,
    conversationKey,
    secondaryDataReady && routeActive,
  );
  const shellConversation = shellConversationLoaded
    ? liveShellConversation
    : cachedShellConversation;

  const shellIsGroup = !!shellConversation?.groupId || conversationKey.startsWith('group:');
  const proximityConnectionStatus = useProximityStore(
    (state) => state.peers[conversationKey]?.connectionStatus ?? 'disconnected',
  );
  const proximityConnectionFailure = useProximityStore(
    (state) => state.peers[conversationKey]?.connectionFailure ?? null,
  );
  const proximityPeerAvailable = useProximityStore(
    (state) => state.discoveries[conversationKey]?.signalFresh === true,
  );
  const { peer: persistedProximityPeer, loaded: proximityPeerLoaded } = useProximityPeer(
    accountPubkey,
    isProximity ? conversationKey : null,
    liveDataReady,
  );
  const previousProximityFailureRef = useRef<NearbyConnectionFailure | null>(null);
  const [manualReconnectPending, setManualReconnectPending] = useState(false);
  const proximityRelationship =
    persistedProximityPeer?.blockedAt != null
      ? 'blocked'
      : persistedProximityPeer?.connectedAt != null
        ? 'trusted'
        : 'unlinked';
  const reconnectNoticeReason =
    isProximity && proximityPeerLoaded && proximityConnectionStatus === 'disconnected'
      ? proximityRelationship === 'unlinked'
        ? 'removed'
        : proximityRelationship === 'trusted' && proximityConnectionFailure === 'rejected'
          ? 'rejected'
          : null
      : null;
  const reconnectNoticeVisible = reconnectNoticeReason != null;
  const topNoticeVisible = relationshipBarVisible || reconnectNoticeVisible;
  const floatingContactPrompt = relationship === 'stranger' && !reconnectNoticeVisible;
  const contentTopInset = floatingContactPrompt
    ? titleClearance + contactPromptHeight
    : topNoticeVisible
      ? 0
      : titleClearance;

  useEffect(() => {
    const previous = previousProximityFailureRef.current;
    previousProximityFailureRef.current = proximityConnectionFailure;
    if (
      isProximity &&
      liveDataReady &&
      proximityConnectionFailure === 'failed' &&
      previous !== 'failed'
    ) {
      showToast(t('nearby.request_failed'), { variant: 'error', target: 'detail' });
    }
  }, [isProximity, liveDataReady, proximityConnectionFailure, t]);

  useEffect(() => {
    if (liveDataReady) return;
    let activationTimer: ReturnType<typeof setTimeout> | null = null;
    const activate = () => {
      if (activationTimer) return;
      activationTimer = setTimeout(() => setLiveDataReady(true), 0);
    };
    const removeTransitionEnd = navigation.addListener(
      'transitionEnd' as never,
      ((event: { data?: { closing?: boolean } }) => {
        if (!event.data?.closing) activate();
      }) as never,
    );
    const fallbackTimer = setTimeout(activate, 500);
    return () => {
      removeTransitionEnd();
      clearTimeout(fallbackTimer);
      if (activationTimer) clearTimeout(activationTimer);
    };
  }, [liveDataReady, navigation]);

  useEffect(() => {
    if (!liveDataReady) return;
    const idleHandle = requestIdleCallback(() => setSecondaryDataReady(true), { timeout: 600 });
    return () => cancelIdleCallback(idleHandle);
  }, [liveDataReady]);

  useEffect(() => {
    graduatedHereRef.current = false;
  }, [conversationKey]);

  // Exclude this conversation from the unread aggregate before the deferred
  // mark-read write. The header can use the inbox snapshot in the meantime.
  useEffect(() => {
    if (!routeActive || !accountPubkey || !conversationKey) return;
    unreadCountService.setActiveConversation({ accountPubkey, conversationKey });
    return () => unreadCountService.setActiveConversation(null);
  }, [accountPubkey, conversationKey, routeActive]);

  useEffect(() => {
    if (!routeActive || !accountPubkey || !conversationKey) return;
    return watchReactionPreviewWhileViewing(accountPubkey, conversationKey);
  }, [accountPubkey, conversationKey, routeActive]);

  useEffect(() => {
    if (params.from !== 'requests') return;
    const sub = navigation.addListener('beforeRemove', (event) => {
      if (!graduatedHereRef.current || event.data.action.type !== 'GO_BACK') return;
      event.preventDefault();
      router.dismissAll();
      router.navigate('/');
    });
    return sub;
  }, [navigation, params.from]);

  const runRelationshipMutation = useCallback(
    (next: PeerRelationship, mutation: () => Promise<void>) => {
      const mutationId = ++relationshipMutationRef.current;
      setOptimisticRelationship({ key: relationshipKey, value: next });
      void mutation().catch(() => {
        if (relationshipMutationRef.current !== mutationId) return;
        setOptimisticRelationship((current) => (current?.key === relationshipKey ? null : current));
      });
    },
    [relationshipKey],
  );

  const handleAddContact = useCallback(() => {
    if (!accountPubkey || !peerPubkey) return;
    graduatedHereRef.current = true;
    runRelationshipMutation('contact', () =>
      addContact(accountPubkey, peerPubkey, { source: 'manual' }),
    );
  }, [accountPubkey, peerPubkey, runRelationshipMutation]);

  const handleBlock = useCallback(() => {
    if (!accountPubkey || !peerPubkey) return;
    const contact = getSessionCachedContact(accountPubkey, peerPubkey);
    const profile = getSessionCachedProfile(peerPubkey);
    const peerName = resolveDisplayName(peerPubkey, {
      petname: contact?.petname,
      displayName: profile?.displayName,
      name: profile?.name,
    });
    void platform.confirmationDialog
      .confirm({
        title: t('chat.block_title', { name: peerName }),
        message: t('chat.block_message'),
        cancelLabel: t('common.cancel'),
        confirmLabel: t('chat.block_confirm'),
        destructive: true,
      })
      .then((confirmed) => {
        if (confirmed) {
          runRelationshipMutation('blocked', () => blockUser(accountPubkey, peerPubkey));
        }
      });
  }, [accountPubkey, peerPubkey, runRelationshipMutation, t]);

  const handleUnblock = useCallback(() => {
    if (!accountPubkey || !peerPubkey) return;
    const next =
      cachedContact === true ? 'contact' : cachedContact === false ? 'stranger' : 'unknown';
    runRelationshipMutation(next, () => unblockUser(accountPubkey, peerPubkey));
  }, [accountPubkey, cachedContact, peerPubkey, runRelationshipMutation]);

  const handleRelationshipChange = useCallback(
    (value: PeerRelationship) => {
      setLiveRelationship({ key: relationshipKey, value });
      setOptimisticRelationship((current) =>
        current?.key === relationshipKey && current.value === value ? null : current,
      );
    },
    [relationshipKey],
  );

  const handleGraduate = useCallback(() => {
    graduatedHereRef.current = true;
  }, []);

  const handleManualReconnect = useCallback(async () => {
    if (!isProximity || !accountPubkey || !conversationKey || manualReconnectPending) return;
    if (!useProximityStore.getState().discoveries[conversationKey]?.signalFresh) return;
    setManualReconnectPending(true);
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (!useProximityStore.getState().discoveries[conversationKey]?.signalFresh) return;
      const result = await proximityService.requestChat(accountPubkey, conversationKey);
      if (result === 'declined')
        showToast(t('nearby.request_declined'), { variant: 'error', target: 'detail' });
      if (result === 'timeout')
        showToast(t('nearby.request_timeout'), { variant: 'error', target: 'detail' });
      if (result === 'failed')
        showToast(t('nearby.request_failed'), { variant: 'error', target: 'detail' });
    } catch {
      showToast(t('nearby.request_failed'), { variant: 'error', target: 'detail' });
    } finally {
      setManualReconnectPending(false);
    }
  }, [accountPubkey, conversationKey, isProximity, manualReconnectPending, t]);

  return (
    <AppScreen edges={[]}>
      <ChromeBlurTarget.Provider value={blurTarget}>
        <ChatFileDropZone
          enabled={fileDropEnabled && !selectionMode && composerFiles.length === 0}
          onDropFiles={setComposerFiles}
        >
          <ChatComposerPanelProvider>
            <ChatComposerPanelBackHandler />
            <ChatSelectionCancelHandler active={selectionMode} onCancel={exitSelection} />
            {liveDataReady && routeActive && isRelationshipEligible ? (
              <ChatRelationshipLiveSync
                key={relationshipKey}
                accountPubkey={accountPubkey}
                peerPubkey={peerPubkey}
                onChange={handleRelationshipChange}
              />
            ) : null}
            {floatingContactPrompt ? (
              <ChatContactPrompt
                ref={topNoticeRef}
                top={titleClearance}
                onLayout={({ nativeEvent: { layout } }) => setContactPromptHeight(layout.height)}
                onAdd={handleAddContact}
                onBlock={handleBlock}
              />
            ) : topNoticeVisible ? (
              <View ref={topNoticeRef} collapsable={false} style={{ marginTop: titleClearance }}>
                {reconnectNoticeVisible ? (
                  <NearbyReconnectNotice
                    reason={reconnectNoticeReason}
                    reconnecting={manualReconnectPending}
                    available={proximityPeerAvailable}
                    onReconnect={() => void handleManualReconnect()}
                  />
                ) : (
                  <ChatBlockedNotice onUnblock={handleUnblock} />
                )}
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              {!supportsChromeBlurTarget || !messageRuntimeReady ? (
                <ChatWallpaper accountPubkey={accountPubkey} conversationKey={conversationKey} />
              ) : null}
              {messageRuntimeReady ? (
                <ChatPageContent
                  key={conversationKey}
                  relationship={
                    liveRelationship?.key === relationshipKey ? liveRelationship.value : 'unknown'
                  }
                  selectionMode={selectionMode}
                  setSelectionMode={setSelectionMode}
                  selectedIds={selectedIds}
                  setSelectedIds={setSelectedIds}
                  composerFiles={composerFiles}
                  setComposerFiles={setComposerFiles}
                  onFileDropEnabledChange={setFileDropEnabled}
                  onGraduate={handleGraduate}
                  composerInsets={composerInsets}
                  composerOcclusionExtra={composerOcclusionExtra}
                  topInset={contentTopInset}
                  topOccluderRef={topNoticeRef}
                  liveDataReady={liveDataReady}
                  secondaryDataReady={secondaryDataReady}
                  routeActive={routeActive}
                  unreadIndicatorsEnabled={unreadIndicatorsEnabled}
                  manualReconnectPending={manualReconnectPending}
                  composerControllerRef={composerControllerRef}
                  onBackdropSourceChange={supportsChromeBlurTarget ? setBackdropSource : undefined}
                  onComposerModelChange={handleComposerModelChange}
                  onComposerControllerAttach={attachComposerController}
                  onComposerControllerDetach={detachComposerController}
                />
              ) : null}
            </View>
            {!selectionMode ? (
              composerGateStatus === null || composerChecking ? (
                <ChatInput
                  key={`composer:${accountPubkey}:${conversationKey}`}
                  composerInsets={composerInsets}
                  composerOcclusionExtra={composerOcclusionExtra}
                  aboveInput={
                    <ForwardConversationBanner
                      accountPubkey={accountPubkey}
                      sourceConversationKey={conversationKey}
                    />
                  }
                  commandPeer={peerPubkey || undefined}
                  commandContext={commandContext}
                  draftKey={conversationKey}
                  liveDataEnabled={!composerChecking && secondaryDataReady && routeActive}
                  checking={composerChecking}
                  groupMembershipPending={composerModel.groupMembershipPending}
                  onSend={sendFromComposer}
                  onPickAttachment={
                    composerModel.attachmentSources.length > 0 ? pickFromComposer : undefined
                  }
                  onPasteFiles={setComposerFiles}
                  attachmentSources={composerModel.attachmentSources}
                  onSendVoice={composerModel.supportsVoice ? sendVoiceFromComposer : undefined}
                  replyTo={composerModel.replyTo}
                  onPressReply={focusComposerReply}
                  focusRequestVersion={composerModel.focusRequestVersion}
                  onCancelReply={cancelComposerReply}
                />
              ) : (
                <ChatComposerGate
                  composerOcclusionExtra={composerOcclusionExtra}
                  aboveInput={
                    <ForwardConversationBanner
                      accountPubkey={accountPubkey}
                      sourceConversationKey={conversationKey}
                    />
                  }
                  status={composerGateStatus}
                  onPressDetails={openComposerGateDetails}
                />
              )
            ) : null}
          </ChatComposerPanelProvider>
          {/* Keep the blur after the dynamic list in render order. Expo BlurView
            otherwise may not refresh content mounted after it. */}
          {selectionMode ? (
            <SelectionHeader count={selectedIds.size} onCancel={exitSelection} />
          ) : (
            <ChatHeader
              counterpartyPubkey={shellIsGroup ? null : conversationKey || null}
              conversationKey={conversationKey}
              groupMemberPubkeys={
                shellIsGroup ? (shellConversation?.memberPubkeys ?? []) : undefined
              }
              fallbackName={shellConversation?.name ?? route?.name}
              proximityConnectionStatus={isProximity ? proximityConnectionStatus : undefined}
              proximityNickname={persistedProximityPeer?.nickname}
              proximityDisplayName={persistedProximityPeer?.displayName}
              identityKind={isProximity ? 'proximity' : 'relay'}
              liveDataEnabled={secondaryDataReady && routeActive}
            />
          )}
        </ChatFileDropZone>
      </ChromeBlurTarget.Provider>
    </AppScreen>
  );
}

type ChatPageContentProps = {
  relationship: PeerRelationship;
  selectionMode: boolean;
  setSelectionMode: Dispatch<SetStateAction<boolean>>;
  selectedIds: Set<string>;
  setSelectedIds: Dispatch<SetStateAction<Set<string>>>;
  composerFiles: ComposerFile[];
  setComposerFiles: Dispatch<SetStateAction<ComposerFile[]>>;
  onFileDropEnabledChange: (enabled: boolean) => void;
  onGraduate: () => void;
  composerInsets?: ComposerInsets;
  composerOcclusionExtra: SharedValue<number>;
  topInset: number;
  topOccluderRef: MutableRefObject<View | null>;
  liveDataReady: boolean;
  secondaryDataReady: boolean;
  routeActive: boolean;
  unreadIndicatorsEnabled: boolean;
  manualReconnectPending: boolean;
  composerControllerRef: MutableRefObject<ChatComposerController | null>;
  onBackdropSourceChange?: (node: View | null) => void;
  onComposerModelChange: (model: ChatComposerModel) => void;
  onComposerControllerAttach: (controller: ChatComposerController) => void;
  onComposerControllerDetach: (controller: ChatComposerController) => void;
};

function ChatPageContent({
  relationship,
  selectionMode,
  setSelectionMode,
  selectedIds,
  setSelectedIds,
  composerFiles,
  setComposerFiles,
  onFileDropEnabledChange,
  onGraduate,
  composerInsets,
  composerOcclusionExtra,
  topInset,
  topOccluderRef,
  liveDataReady,
  secondaryDataReady,
  routeActive,
  unreadIndicatorsEnabled,
  manualReconnectPending,
  composerControllerRef,
  onBackdropSourceChange,
  onComposerModelChange,
  onComposerControllerAttach,
  onComposerControllerDetach,
}: ChatPageContentProps) {
  const insets = useSafeAreaInsets();
  const composerClearance = bottomBarHeight + getComposerBottomInset(insets.bottom);
  const { t } = useTranslation();
  const { copyText } = useClipboard({ trackCopied: false, toastTarget: 'detail' });
  const c = useThemeColors();
  const attachmentLabels = useMemo(
    () => ({
      file: t('conversations.attachment_file_preview'),
      image: t('conversations.attachment_image_preview'),
      video: t('conversations.attachment_video_preview'),
      voice: t('conversations.attachment_voice_preview'),
    }),
    [t],
  );
  const params = useLocalSearchParams<{
    key: string | string[];
    from?: string | string[];
    focus?: string | string[];
    focusOrderAt?: string | string[];
    focusRequestId?: string | string[];
    focusAt?: string | string[];
    transport?: string | string[];
    name?: string | string[];
  }>();
  const route = parseConversationRouteParams(params);
  const conversationKey = route?.key ?? '';
  const accountPubkey = useActiveAccount((s) => s.activePubkey);
  const selfProfile = useProfile(accountPubkey, secondaryDataReady && routeActive);
  const { wallets } = useWallets(accountPubkey, secondaryDataReady && routeActive);
  const hasConnectedWallet = wallets.some((wallet) => wallet.accountPubkey === accountPubkey);
  const paymentRequestAvailable =
    hasConnectedWallet || !!(selfProfile?.lud16 || selfProfile?.lud06);
  const emojiCollection = useCustomEmojis(accountPubkey, secondaryDataReady && routeActive);
  const ownedEmojiPacks = useMemo(
    () =>
      accountPubkey
        ? emojiCollection.packs.filter((pack) => pack.authorPubkey === accountPubkey)
        : [],
    [accountPubkey, emojiCollection.packs],
  );
  // Quick reactions for the long-press pill — user-configurable (Me → Chats →
  // Quick reactions); the "⋯" still opens the full picker.
  const quickEmojis = useReactionPrefsStore((s) => s.quickEmojis);
  const routeIsProximity = route?.transport === 'proximity';
  const { conversation, loaded: conversationLoaded } = useConversation(
    accountPubkey ?? '',
    conversationKey,
    routeActive && (liveDataReady || routeIsProximity),
  );
  const { values: expirySettings } = useMessageExpirySettings(accountPubkey ?? '');
  const isProximity = routeIsProximity || conversation?.deliveryKind === 'proximity';
  const isGroup =
    !isProximity && (conversationKey.startsWith('group:') || conversation?.groupId != null);
  const groupMembers = useMemo(
    () => conversation?.memberPubkeys ?? [],
    [conversation?.memberPubkeys],
  );
  const groupMembershipPending = isGroup && !conversationLoaded;
  const groupReadOnly =
    isGroup && conversationLoaded && (!accountPubkey || !groupMembers.includes(accountPubkey));
  const groupSendBlocked = groupMembershipPending || groupReadOnly;
  const deliveryKind = isProximity ? 'proximity' : 'relay';
  const attachmentSources = useMemo(
    () => conversationAttachmentSources(paymentRequestAvailable),
    [paymentRequestAvailable],
  );
  const supportsVoice = conversationSupportsContent('audio');
  const supportedMediaTypes = useMemo<ImagePicker.MediaType[]>(() => {
    const types: ImagePicker.MediaType[] = [];
    if (conversationSupportsContent('image')) types.push('images');
    if (conversationSupportsContent('video')) types.push('videos');
    return types;
  }, []);
  const proximityPeerDisplayName = isProximity ? (conversation?.name ?? route?.name ?? null) : null;
  // Contact-card send: the shared share/forward confirmation, addressed to this
  // conversation, previewing the real outgoing bubble.
  const cardShareTarget = useMemo<ShareTarget>(
    () => ({
      conversationKey,
      deliveryKind,
      group: isGroup,
      groupMemberPubkeys: isGroup ? groupMembers : undefined,
      name: isProximity ? proximityPeerDisplayName : null,
    }),
    [conversationKey, deliveryKind, groupMembers, isGroup, isProximity, proximityPeerDisplayName],
  );
  const cardPreviewMessages = useMemo<ForwardMessage[]>(
    () =>
      accountPubkey
        ? [{ kind: KIND_CHAT, content: shareContactContent(accountPubkey), tags: [] }]
        : [],
    [accountPubkey],
  );
  const { identity: liveProximityIdentity } = useProximityIdentity(
    accountPubkey,
    routeActive && (liveDataReady || isProximity),
  );
  // The nearby service and inbox live query both warm this account-scoped
  // session cache. Reading it synchronously prevents the first message paint
  // from classifying every nearby rumor as remote while this fallback query
  // resolves. A genuinely cold entry holds the rows instead of mispainting.
  const proximitySelfPubkey = useMemo(() => {
    if (!accountPubkey) return undefined;
    if (liveProximityIdentity?.accountPubkey === accountPubkey) {
      return rememberProximityPubkey(accountPubkey, liveProximityIdentity.proximityPubkey);
    }
    return getCachedProximityPubkey(accountPubkey);
  }, [accountPubkey, liveProximityIdentity]);
  const proximityOwnershipLoaded =
    !isProximity ||
    (conversationLoaded && !!proximitySelfPubkey && conversation?.proximityAccountPubkey != null);
  const proximityHistoryReadOnly =
    isProximity &&
    proximityOwnershipLoaded &&
    conversation?.proximityAccountPubkey !== proximitySelfPubkey;
  const messageSelfPubkey = isProximity ? proximitySelfPubkey : (accountPubkey ?? undefined);
  const menuQuickEmojis = quickEmojis;
  // Nearby peers have no relay-contact subscription; own-history chats do not
  // need one. Neither should wait indefinitely for a relationship verdict.
  const remoteContentMode = conversationRemoteContentMode(
    conversationLoaded,
    isProximity
      ? 'stranger'
      : isGroup
        ? conversation?.hasReplied
          ? 'contact'
          : 'stranger'
        : conversationKey === accountPubkey
          ? 'contact'
          : relationship,
  );
  // The window carries reactions (kind 7) in the same stream; split them out —
  // bubbles render as messages, reactions as chips on their target.
  // A cold local history starts reading as soon as the message viewport mounts.
  // Warm histories can paint from memory while the push transition stays quiet.
  const [hasWarmTail] = useState(
    () =>
      (getWarmedMessageTailPresentation(accountPubkey ?? '', conversationKey)?.messagesAscending
        .length ?? 0) > 0,
  );
  const {
    messages: windowRows,
    bubbleMessages: messages,
    reactionsByMessageId,
    presentationsByMessageId,
    bubbleRenderItemsById,
    replyTargetsById: referencedById,
    deletedMessageIds,
    loadOlder,
    loadNewer,
    hasMore,
    loadingOlder,
    loadingNewer,
    hasMoreNewer,
    oldestBoundary,
    tailJumpVersion,
    anchored,
    windowLoaded,
    focusAnchor,
    jumpToTail: resetMessageWindowToTail,
  } = useMessages(
    accountPubkey ?? '',
    conversationKey,
    liveDataReady && routeActive,
    messageSelfPubkey ?? '',
    isProximity,
    routeActive && (liveDataReady || !hasWarmTail),
  );
  // Prime the jump on render so MessageList can open at the target window.
  const routeFocusId = routeHexIdParam(params.focus);
  const focusToken = routeOpaqueIdParam(params.focusRequestId, 48);
  const routeFocusRequestId =
    focusToken && routeFocusId ? `${routeFocusId}:${focusToken}` : routeFocusId;
  const [messageFocus, setMessageFocus] = useState(() =>
    routeFocusId ? { id: routeFocusId, requestId: routeFocusRequestId } : null,
  );
  const jumpToTail = useCallback(() => {
    setMessageFocus(null);
    resetMessageWindowToTail();
  }, [resetMessageWindowToTail]);
  const focusAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    const orderAt =
      typeof params.focusOrderAt === 'string'
        ? Number(params.focusOrderAt)
        : typeof params.focusAt === 'string'
          ? Number(params.focusAt) * 1000
          : undefined;
    if (routeFocusId && orderAt && focusAppliedRef.current !== routeFocusRequestId) {
      focusAppliedRef.current = routeFocusRequestId;
      setMessageFocus({ id: routeFocusId, requestId: routeFocusRequestId });
      focusAnchor({ id: routeFocusId, orderAt });
    }
  }, [routeFocusId, routeFocusRequestId, params.focusOrderAt, params.focusAt, focusAnchor]);
  const loadedMessageIds = useMemo(
    () => new Set(messages.map((message) => message.id)),
    [messages],
  );

  // Optimistic text bubbles: rendered the instant Send is tapped, before the
  // rumor is written to the DB and round-tripped through the live query — so a
  // sent message appears immediately. The optimistic row uses the deterministic
  // rumor id from the start, so the DB handoff preserves the FlatList key and
  // cannot restart the in-progress scroll-to-tail animation.
  const [optimistic, setOptimistic] = useState<MessageRow[]>([]);
  // Storage may publish the same ID before its first list cell mounts.
  const composerSendEntrance = useRef<string | null>(null);

  const visibleOptimistic = useMemo(
    () =>
      optimistic.length === 0
        ? optimistic
        : optimistic.filter(
            (row) => !loadedMessageIds.has(row.id) && !deletedMessageIds.has(row.id),
          ),
    [optimistic, loadedMessageIds, deletedMessageIds],
  );
  const displayMessages = useMemo(
    () => (visibleOptimistic.length === 0 ? messages : [...messages, ...visibleOptimistic]),
    [messages, visibleOptimistic],
  );
  // Give optimistic rows a synthetic 'signing' delivery so they show the same
  // [text · time · status] shape as the real bubble that replaces them — the
  // handoff is then seamless (no width change from a missing status glyph).
  const deliveriesForDisplay = useMemo(() => {
    const m: Record<string, MessageDelivery> = {};
    for (const o of visibleOptimistic) {
      m[o.id] = isProximity
        ? { rumorId: o.id, phase: 'queued', transport: 'proximity', copies: [] }
        : { rumorId: o.id, phase: 'signing', copies: [] };
    }
    return m;
  }, [visibleOptimistic, isProximity]);

  // Drop optimistic rows once their real DB row has landed; reset on conv change.
  useEffect(() => {
    setOptimistic((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter(
        (row) => !loadedMessageIds.has(row.id) && !deletedMessageIds.has(row.id),
      );
      return next.length === prev.length ? prev : next;
    });
  }, [loadedMessageIds, deletedMessageIds]);
  useEffect(() => {
    setOptimistic([]);
  }, [conversationKey]);

  const inFlight = useInFlightAttachmentsFor(accountPubkey ?? '', conversationKey);
  const enqueuePending = usePendingAttachmentsStore((s) => s.enqueue);
  const removeOnePending = usePendingAttachmentsStore((s) => s.removeOne);
  const markSendingPending = usePendingAttachmentsStore((s) => s.markSending);
  // Explicit UI events for MessageList. Store hydration must never be mistaken
  // for a new send/failure when reopening a conversation.
  const [pendingTailVersion, setPendingTailVersion] = useState(0);
  const [pendingFailureVersion, setPendingFailureVersion] = useState(0);
  const attachmentAbortControllersRef = useRef(pendingAttachmentSendService.controllers);
  const attachmentStagingRef = useRef(pendingAttachmentSendService.staging);

  const [replyingTo, setReplyingTo] = useState<MessageRow | null>(null);
  const markDisappearingMessagesSeen = useCallback(
    (ids: string[], seenAt: number) =>
      accountPubkey
        ? dmService.markDisappearingMessagesSeen(accountPubkey, conversationKey, ids, seenAt)
        : Promise.resolve(),
    [accountPubkey, conversationKey],
  );
  const messageListRef = useRef<MessageListHandle | null>(null);
  const [replyFocusRequestVersion, setReplyFocusRequestVersion] = useState(0);
  const [pendingReplyTarget, setPendingReplyTarget] = useState<MessageRow | null>(null);
  // Long-press action-menu target: the message, its measured rect, and a
  // ready-to-render lifted copy. Cleared on dismiss.
  const [menuTarget, setMenuTarget] = useState<MessageRow | null>(null);
  const [liftedTimedId, setLiftedTimedId] = useState<string | null>(null);
  const [pendingMenuTarget, setPendingMenuTarget] = useState<PendingAttachment | null>(null);
  // The lifted bubble's screen rect + render data, set/cleared as one (the menu
  // is shown while this is non-null). `menuTarget` is tracked separately because
  // it must outlive this across the "⋯" → emoji-picker handoff.
  const [menuAnchor, setMenuAnchor] = useState<{
    rect: BubbleRect;
    bubble: LiftedBubble;
    contentTop?: number;
    contentBottom?: number;
  } | null>(null);
  // The menu needs window coordinates from the stationary list viewport.
  // Android's Expo blur target ref is for sampling and cannot measure a view.
  const messageViewportRef = useRef<View>(null);
  const backdropSourceRef = useRef<View>(null);
  useLayoutEffect(() => {
    if (!onBackdropSourceChange) return;
    onBackdropSourceChange(backdropSourceRef.current);
    return () => onBackdropSourceChange(null);
  }, [onBackdropSourceChange]);
  const startForwardDraft = useForwardDraftStore((state) => state.start);
  const completedForward = useForwardDraftStore((state) => state.completed);
  const consumeForwardCompletion = useForwardDraftStore((state) => state.consumeCompletion);
  // A message-menu forward waits for that native Modal to unmount before the
  // route push begins, otherwise the outgoing menu can overlap the incoming
  // page transition on iOS.
  const [pendingForwardMessages, setPendingForwardMessages] = useState<ForwardMessage[] | null>(
    null,
  );
  // Full emoji picker (opened from the pill's "⋯"); keeps `menuTarget` as the
  // reaction target while the context menu itself is hidden.
  const [emojiPickerMounted, setEmojiPickerMounted] = useState(false);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [emojiPickerAnchor, setEmojiPickerAnchor] = useState<EmojiPickerPopoverAnchor | null>(null);
  // Hand off the overlay after the action menu has released its lifted copy.
  const [pendingPicker, setPendingPicker] = useState(false);
  const [pendingPickerAnchor, setPendingPickerAnchor] = useState<EmojiPickerPopoverAnchor | null>(
    null,
  );
  // A reaction chosen from the pill, applied only after the menu has fully
  // closed: adding a reaction grows the row (a chip appears) and the inverted
  // list nudges the bubble up, which would otherwise misalign the still-showing
  // lifted copy and flash a second bubble.
  const [pendingReaction, setPendingReaction] = useState<{
    target: MessageRow;
    emoji: QuickReaction;
  } | null>(null);
  const [detailRumorId, setDetailRumorId] = useState<string | null>(null);
  const [detailTimedId, setDetailTimedId] = useState<string | null>(null);
  // "Info" was tapped: wait for the lifted copy to finish closing before the
  // detail sheet can change focus and move its source message.
  const [pendingDetailId, setPendingDetailId] = useState<string | null>(null);
  const [pendingDeletion, setPendingDeletion] = useState<MessageRow | null>(null);
  const [deletion, setDeletion] = useState<{
    targets: readonly MessageRow[];
    fromSelection: boolean;
  } | null>(null);
  const [deletionOpen, setDeletionOpen] = useState(false);
  const [deleteForEveryone, setDeleteForEveryone] = useState(false);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [copyingPendingCounts, setCopyingPendingCounts] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  const [pendingCopyAttachment, setPendingCopyAttachment] = useState<
    { meta: FileAttachmentMeta; senderPubkey?: string } | PendingAttachment | null
  >(null);
  const [pendingSaveUpload, setPendingSaveUpload] = useState<PendingAttachment | null>(null);
  // Enter selection mode only *after* the action menu has fully closed, so the
  // bubble's selection shift doesn't animate while the lifted copy is still
  // retreating to the (un-shifted) original position — they'd visibly diverge.
  const [pendingSelectId, setPendingSelectId] = useState<string | null>(null);
  const [pendingPackPickerEmoji, setPendingPackPickerEmoji] = useState<CustomEmoji | null>(null);
  const [packPickerEmoji, setPackPickerEmoji] = useState<CustomEmoji | null>(null);
  const [packPickerVisible, setPackPickerVisible] = useState(false);
  const pendingPackEditorRef = useRef<{
    emoji: CustomEmoji;
    coordinate?: string;
  } | null>(null);

  const expiredMenu = liftedTimedId != null && deletedMessageIds.has(liftedTimedId);
  const expiredDetail = detailTimedId != null && deletedMessageIds.has(detailTimedId);
  useEffect(() => {
    if (!expiredMenu) return;
    setMenuTarget(null);
    setMenuAnchor(null);
    setLiftedTimedId(null);
    setPendingReplyTarget(null);
    setPendingReaction(null);
    setPendingPicker(false);
    setPendingPickerAnchor(null);
    setPendingSelectId(null);
    setPendingDeletion(null);
    setPendingDetailId(null);
    setPendingPackPickerEmoji(null);
  }, [expiredMenu]);
  useEffect(() => {
    if (!expiredDetail) return;
    setDetailRumorId(null);
    setDetailTimedId(null);
  }, [expiredDetail]);

  const messageIds = loadedMessageIds;

  useEffect(() => {
    if (
      !completedForward ||
      completedForward.accountPubkey !== accountPubkey ||
      completedForward.sourceConversationKey !== conversationKey ||
      !consumeForwardCompletion(completedForward.id)
    ) {
      return;
    }
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, [
    accountPubkey,
    completedForward,
    consumeForwardCompletion,
    conversationKey,
    setSelectedIds,
    setSelectionMode,
  ]);

  // The conversation_key IS the counterparty pubkey (our own, for a note-to-self),
  // so the counterparty set is just it.
  const counterparties = useMemo(
    () => (isGroup ? groupMembers.filter((member) => member !== accountPubkey) : [conversationKey]),
    [accountPubkey, conversationKey, groupMembers, isGroup],
  );

  // Begin direct-chat reachability resolution during the route transition.
  // Local reads leave the composer visible. Only a blocking relay lookup
  // shows progress, and an unavailable peer gets a reason.
  const dmSupport = useDmSupport(accountPubkey ?? '', isProximity || isGroup ? [] : counterparties);
  const [showUnsupported, setShowUnsupported] = useState(false);
  const [cardSheetOpen, setCardSheetOpen] = useState(false);
  // Attachment-tray open state, lifted here so a tap on the messages can close
  // it (a transparent overlay below covers the list while it's open).
  const [photoCaptureOpen, setPhotoCaptureOpen] = useState(false);
  const capturedPhotoRef = useRef<PickedAttachment | null>(null);
  const [pickedAttachments, setPickedAttachments] = useState<PickedAttachment[]>([]);
  const [pickedConfirmationVisible, setPickedConfirmationVisible] = useState(false);
  const pickedConfirmationFiles = useMemo<AttachmentConfirmationFile[]>(
    () =>
      pickedAttachments.map(({ uri, ...file }) => ({
        ...file,
        source: { kind: 'uri', uri },
      })),
    [pickedAttachments],
  );
  const composerConfirmationFiles = useMemo<AttachmentConfirmationFile[]>(
    () =>
      composerFiles.map(({ file, uri, temporary: _temporary, ...item }) => ({
        ...item,
        source: file ? { kind: 'browser' as const, file } : { kind: 'uri' as const, uri },
      })),
    [composerFiles],
  );

  // A recheck (or a live key/relay update) that makes the peer reachable closes
  // the reason sheet — the composer takes over and there's nothing left to show.
  useEffect(() => {
    if (dmSupport.status === 'ready') setShowUnsupported(false);
  }, [dmSupport.status]);

  const fileDropEnabled =
    !selectionMode &&
    composerFiles.length === 0 &&
    pickedAttachments.length === 0 &&
    (isProximity
      ? !!proximitySelfPubkey && proximityOwnershipLoaded && !proximityHistoryReadOnly
      : isGroup
        ? !groupSendBlocked
        : dmSupport.status === 'ready');
  useEffect(() => {
    onFileDropEnabledChange(fileDropEnabled);
  }, [fileDropEnabled, onFileDropEnabledChange]);

  const replyingToSenderProfile = useProfile(
    replyingTo?.senderPubkey ?? null,
    secondaryDataReady && routeActive,
  );
  const replyingToSenderContact = useContact(
    accountPubkey ?? '',
    replyingTo?.senderPubkey ?? '',
    secondaryDataReady && routeActive,
  );

  useEffect(() => {
    if (!secondaryDataReady || !routeActive) return;
    if (isProximity) return;
    if (!conversationKey) return;
    // Queue one device-wide task per peer for key-announcement and DM-relay freshness.
    if (accountPubkey) {
      dmService.refreshCounterpartyMessagingMetadata(accountPubkey, counterparties);
    }
  }, [
    accountPubkey,
    counterparties,
    conversationKey,
    isProximity,
    routeActive,
    secondaryDataReady,
  ]);

  useEffect(() => {
    if (!liveDataReady || !routeActive) return;
    if (!isProximity || !accountPubkey || proximityHistoryReadOnly) return;
    let release: (() => void) | null = null;
    let cancelled = false;
    void proximityService
      .acquire(accountPubkey, { activePeer: conversationKey })
      .then((cleanup) => {
        if (cancelled) cleanup();
        else release = cleanup;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      release?.();
    };
  }, [
    accountPubkey,
    conversationKey,
    isProximity,
    liveDataReady,
    proximityHistoryReadOnly,
    routeActive,
  ]);

  // The unread watermark frozen at the moment this chat was opened — drives the
  // "unread messages" divider. Captured before marking the conversation read
  // (which wipes it). Only set when there's a real boundary to draw: some unread
  // *and* a prior read point above them (`lastReadOrderAt`); a never-opened
  // conversation has no read history to divide from, so no divider.
  const [unreadBoundary, setUnreadBoundary] = useState<
    | {
        orderAt: number;
        id: string | null;
        firstUnreadOrderAt: number;
        firstUnreadId: string;
        count: number;
      }
    | null
    | undefined
  >(undefined);
  useEffect(() => {
    if (!liveDataReady || !routeActive) return;
    if (!accountPubkey || !conversationKey) return;
    dmService.setActiveConversation(accountPubkey, conversationKey);
    setUnreadBoundary(undefined);
    let cancelled = false;
    void dmService
      .captureUnreadAndMarkRead(accountPubkey, conversationKey)
      .then((b) => {
        if (cancelled) return;
        if (
          b.unreadCount > 0 &&
          b.lastReadOrderAt != null &&
          b.firstUnreadOrderAt != null &&
          b.firstUnreadMessageId != null
        ) {
          setUnreadBoundary({
            orderAt: b.lastReadOrderAt,
            id: b.lastReadMessageId,
            firstUnreadOrderAt: b.firstUnreadOrderAt,
            firstUnreadId: b.firstUnreadMessageId,
            count: b.unreadCount,
          });
        } else {
          setUnreadBoundary(null);
        }
      })
      .catch(() => {
        if (!cancelled) setUnreadBoundary(null);
      });
    return () => {
      cancelled = true;
      dmService.clearActiveConversation();
    };
  }, [accountPubkey, conversationKey, liveDataReady, routeActive]);

  // Reconcile sent placeholders against the DB: once the real rumor renders,
  // drop the in-memory bubble. MessageList already hides it this same frame,
  // so this is just store cleanup.
  useEffect(() => {
    // Keep the permanent-mirror handoff row while a menu or clipboard request
    // owns it. The list already hides sent placeholders, so this adds no row.
    const retained = new Set(copyingPendingCounts.keys());
    if (pendingMenuTarget) retained.add(pendingMenuTarget.tempId);
    if (pendingCopyAttachment && 'localUri' in pendingCopyAttachment) {
      retained.add(pendingCopyAttachment.tempId);
    }
    reconcileRenderedPendingAttachments(inFlight, messageIds, retained, removeOnePending);
  }, [
    messageIds,
    inFlight,
    pendingMenuTarget,
    pendingCopyAttachment,
    copyingPendingCounts,
    removeOnePending,
  ]);

  function recoverProximityDelivery() {
    if (!isProximity || !accountPubkey || proximityHistoryReadOnly) return;
    void proximityService
      .recoverConnection(accountPubkey, conversationKey)
      .catch(() => showToast(t('nearby.request_failed'), { variant: 'error', target: 'detail' }));
  }

  /** Chat and external shares use the same pending-bubble upload lifecycle. */
  async function uploadOnePending(
    item: PendingAttachment,
    controller: AbortController,
  ): Promise<void> {
    await pendingAttachmentSendService.upload(
      [{ item, target: { deliveryKind, conversationKey, group: isGroup } }],
      controller,
      {
        subject: conversation?.name ?? undefined,
        onLocalFileReady: async ({ uri, mime }) => {
          if (mime.startsWith('image/')) await ExpoImage.prefetch(uri, 'memory-disk');
        },
        onSent: recoverProximityDelivery,
        onFailed: () => setPendingFailureVersion((version) => version + 1),
      },
    );
  }

  function handleSend(text: string, customEmojis: CustomEmoji[]) {
    if (!accountPubkey || text.length === 0) {
      return Promise.reject(new Error('Message is empty'));
    }
    if (isProximity && (!proximitySelfPubkey || proximityHistoryReadOnly)) {
      return Promise.reject(new Error('Nearby conversation is not writable'));
    }
    if (groupSendBlocked) {
      return Promise.reject(new Error('Group conversation is not writable'));
    }

    // Sending from a search jump returns to the live tail so the optimistic
    // message appears in chronological context.
    if (anchored) jumpToTail();

    // A send graduates a request out of the inbox gate.
    onGraduate();

    const replyToId = replyingTo?.id;
    setReplyingTo(null);

    // No SecureStore read here — the service already holds the encryption
    // keypair; awaiting a keychain read would delay the optimistic bubble.
    // Show the bubble synchronously, before the DB write + live-query round
    // trip, so it appears the instant Send is tapped.
    // Monotonic, captured here at tap time so rapid sends keep millisecond order;
    // threaded into sendMessage so the optimistic bubble and stored rumor share it.
    const timestamp = nextRumorTimestamp();
    const emojiTags = customEmojis.map(buildEmojiTag);
    const seconds = isGroup
      ? 0
      : (messageExpiryDuration(
          expirySettings,
          conversationKey,
          conversation?.disappearAfterSeconds,
        ) ??
        expirySettings?.get(DEFAULT_MESSAGE_EXPIRY_SLOT) ??
        0);
    const duration = seconds > 0 ? seconds : null;
    let tags: string[][] = counterparties.map((r) => ['p', r]);
    if (isGroup && conversation?.groupId) {
      tags.push(['h', conversation.groupId]);
      tags.push(['subject', conversation.name ?? '']);
      if (replyToId) tags.push(['e', replyToId]);
      tags.push(...emojiTags);
    } else {
      tags.push(...emojiTags);
      if (replyToId) tags.push(['e', replyToId]);
      if (!isProximity && conversation?.name) tags.push(['subject', conversation.name]);
    }
    if (duration !== null) tags.push(messageExpirationTag(timestamp.createdAt, duration));
    tags = withMessageOrderTag(tags, timestamp.millisecond);
    const template = {
      kind: 14,
      content: text,
      tags,
      created_at: timestamp.createdAt,
    };
    const optimisticRumor = buildRumor(
      template,
      isProximity ? proximitySelfPubkey! : accountPubkey,
    );
    const optimisticRow: MessageRow = {
      accountPubkey,
      deleted: false,
      id: optimisticRumor.id!,
      conversationKey,
      senderPubkey: isProximity ? proximitySelfPubkey! : accountPubkey,
      kind: 14,
      content: text,
      disappearAfterSeconds: duration,
      expiresAt: duration === null ? null : (timestamp.createdAt + duration) * 1000,
      createdAt: timestamp.createdAt,
      orderAt: timestamp.orderAt,
      replyToId: replyToId ?? null,
      subject: isProximity || isGroup ? null : (conversation?.name ?? null),
      tags,
      rumor: optimisticRumor,
      deliveryStatus: null,
      deliveryError: null,
      sourceRelays: null, // our own outgoing message — no inbound source
    };
    composerSendEntrance.current = optimisticRow.id;
    setOptimistic((prev) => [...prev, optimisticRow]);
    const discardOptimisticRow = () => {
      if (composerSendEntrance.current === optimisticRow.id) composerSendEntrance.current = null;
      setOptimistic((prev) => prev.filter((row) => row.id !== optimisticRow.id));
    };
    // Defer the encrypt/store/publish to the next macrotask. expo-sqlite runs
    // synchronously and gift-wrap signing (NIP-44 + schnorr) is heavy CPU;
    // awaiting them here keeps the JS thread busy in one microtask chain, so
    // React can't paint the optimistic bubble / cleared input until it all
    // finishes (~0.5s). A macrotask lets the UI paint first, then the work
    // runs. On failure the optimistic bubble is rolled back.
    return new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        void conversationSendService
          .sendMessage({
            accountPubkey,
            target: { deliveryKind, conversationKey, group: isGroup },
            content: text,
            replyToId,
            subject: isProximity || isGroup ? undefined : (conversation?.name ?? undefined),
            extraTags: emojiTags,
            timestamp,
          })
          .then(({ rumorId }) => {
            if (
              rumorId !== optimisticRow.id ||
              (optimisticRow.expiresAt != null && optimisticRow.expiresAt <= Date.now())
            ) {
              discardOptimisticRow();
            }
            // Persist the immutable rumor and outbox entry before connection
            // recovery. A declined or unavailable peer therefore leaves a
            // visible queued message instead of restoring it to the composer.
            recoverProximityDelivery();
            resolve();
          })
          .catch((error) => {
            discardOptimisticRow();
            reject(error);
          });
      }, 0);
    });
  }

  /** Reserve attachment ordering slots, enqueue their placeholders immediately,
   * and resolve after every upload attempt settles. */
  function sendAttachments(
    parts: Omit<
      PendingAttachment,
      | 'accountPubkey'
      | 'conversationKey'
      | 'localName'
      | 'status'
      | 'startedAt'
      | 'messageOrderAt'
      | 'replyToId'
      | 'error'
    >[],
    onStaged?: (items: PendingAttachment[]) => void,
  ): Promise<void> {
    if (!accountPubkey || parts.length === 0) return Promise.resolve();
    if (groupSendBlocked) return Promise.resolve();
    if (isProximity && proximityHistoryReadOnly) return Promise.resolve();
    // As with text, leave an anchored jump before showing the attachment.
    if (anchored) jumpToTail();
    onGraduate();
    const replyToId = replyingTo?.id;
    setReplyingTo(null);
    const baseTs = Math.floor(Date.now() / 1000);
    const items: PendingAttachment[] = parts.map((p, idx) => ({
      ...p,
      accountPubkey,
      conversationKey,
      status: 'preparing',
      startedAt: baseTs + idx,
      messageOrderAt: nextRumorTimestamp().orderAt,
      replyToId,
    }));
    for (const item of items) {
      attachmentTransferStore
        .getState()
        .update(
          attachmentTransferKey(accountPubkey, item.tempId),
          'upload',
          UPLOAD_PREPARING_PERCENT,
          100,
        );
    }
    const attemptControllers = new Map<string, AbortController>();
    for (const item of items) {
      const controller = new AbortController();
      attemptControllers.set(item.tempId, controller);
      attachmentAbortControllersRef.current.set(item.tempId, controller);
    }
    setPendingTailVersion((version) => version + 1);
    const stagedBatch = enqueuePending(items);
    void stagedBatch.then((stagedItems) => {
      onStaged?.(stagedItems);
    });
    const uploads = items.map((item) => {
      const staged = stagedBatch.then(
        (stagedItems) => stagedItems.find((candidate) => candidate.tempId === item.tempId) ?? null,
      );
      attachmentStagingRef.current.set(item.tempId, staged);
      void staged.finally(() => {
        if (attachmentStagingRef.current.get(item.tempId) === staged) {
          attachmentStagingRef.current.delete(item.tempId);
        }
      });
      return staged.then((stagedItem) => {
        const controller = attemptControllers.get(item.tempId);
        if (stagedItem && controller) {
          return uploadOnePending(stagedItem, controller);
        }
      });
    });
    return Promise.all(uploads).then(() => undefined);
  }

  function sendComposerFiles(imageQuality: ImageSendQuality, supplementaryMessage: string) {
    if (composerFiles.length === 0 || groupSendBlocked) return;
    if (isProximity && (!proximityOwnershipLoaded || proximityHistoryReadOnly)) return;
    const sourceUris = new Map<string, string>();
    const temporaryFiles = composerFiles.filter((file) => file.temporary);
    const parts = composerFiles.map((file) => {
      const tempId = newTempId();
      const sourceUri = file.file ? URL.createObjectURL(file.file) : file.uri;
      if (file.file) sourceUris.set(tempId, sourceUri);
      return {
        tempId,
        localUri: sourceUri,
        mime: file.mime,
        width: file.width,
        height: file.height,
        name: file.name,
        size: file.size || undefined,
        imageQuality,
      };
    });
    // Confirmation is now committed. Close the dialog before staging begins so
    // its Cancel/remove actions cannot contradict an already-started send.
    setComposerFiles([]);
    void sendAttachments(parts, (stagedItems) => {
      // Once the durable pending copy exists, release Chromium's temporary
      // browser blob. A staging failure keeps the URL alive for the current
      // upload/retry attempt instead of discarding the user's selected file.
      for (const item of stagedItems) {
        if (!item.localName) continue;
        const sourceUri = sourceUris.get(item.tempId);
        if (sourceUri) URL.revokeObjectURL(sourceUri);
      }
      discardTemporaryComposerFiles(temporaryFiles);
    }).catch(() => discardTemporaryComposerFiles(temporaryFiles));
    if (supplementaryMessage) void handleSend(supplementaryMessage, []).catch(() => {});
  }

  function previewMedia(assets: ImagePicker.ImagePickerAsset[]) {
    setPickedAttachments(
      assets.map((asset) => ({
        uri: asset.uri,
        mime: asset.mimeType ?? (asset.type === 'video' ? 'video/mp4' : 'image/jpeg'),
        name: asset.fileName ?? undefined,
        size: asset.fileSize,
        width: asset.width,
        height: asset.height,
      })),
    );
    setPickedConfirmationVisible(true);
  }

  function sendPickedAttachments(imageQuality: ImageSendQuality, supplementaryMessage: string) {
    const files = pickedAttachments;
    if (files.length === 0 || groupSendBlocked) return;
    setPickedConfirmationVisible(false);
    void sendAttachments(
      files.map((file) => ({
        tempId: newTempId(),
        localUri: file.uri,
        mime: file.mime,
        width: file.width,
        height: file.height,
        name: file.name,
        size: file.size,
        imageQuality: file.mime.startsWith('image/') ? imageQuality : undefined,
      })),
    );
    if (supplementaryMessage) void handleSend(supplementaryMessage, []).catch(() => {});
  }

  function handleSendVoice(payload: VoicePayload) {
    void sendAttachments([
      {
        tempId: newTempId(),
        localUri: payload.uri,
        mime: payload.mime,
        durationSec: payload.durationSec,
        waveform: payload.waveform,
      },
    ]);
  }

  async function pickFromCamera() {
    if (IS_ELECTRON) {
      capturedPhotoRef.current = null;
      setPhotoCaptureOpen(true);
      return;
    }
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      await platform.confirmationDialog.notify({
        title: t('attach.camera_permission'),
        okLabel: t('common.ok'),
      });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: supportedMediaTypes,
      quality: 1,
      exif: false,
    });
    if (result.canceled || result.assets.length === 0) return;
    previewMedia(result.assets);
  }

  async function pickFromLibrary() {
    // Android's system picker needs no library grant; iOS needs one for original videos.
    if (IS_IOS) {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        await platform.confirmationDialog.notify({
          title: t('attach.library_permission'),
          okLabel: t('common.ok'),
        });
        return;
      }
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: supportedMediaTypes,
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 1,
      exif: false,
    });
    if (result.canceled || result.assets.length === 0) return;
    previewMedia(result.assets);
  }

  async function pickFiles() {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled || result.assets.length === 0) return;
    setPickedAttachments(
      result.assets.map((asset) => ({
        uri: asset.uri,
        mime: asset.mimeType ?? 'application/octet-stream',
        name: asset.name,
        size: asset.size ?? undefined,
      })),
    );
    setPickedConfirmationVisible(true);
  }

  function createInvoiceForConversation() {
    if (!accountPubkey || !conversationKey || !paymentRequestAvailable) return;
    router.push(
      `/wallet-receive?conversationKey=${encodeURIComponent(conversationKey)}&transport=${deliveryKind}`,
    );
  }

  function launchPicker(source: AttachmentSource) {
    if (!accountPubkey) return;
    if (source === 'invoice') createInvoiceForConversation();
    else if (source === 'card') setCardSheetOpen(true);
    else if (source === 'camera') void pickFromCamera();
    else if (source === 'library') void pickFromLibrary();
    else void pickFiles();
  }

  function sendContactCard() {
    if (!accountPubkey) return;
    setCardSheetOpen(false);
    void handleSend(shareContactContent(accountPubkey), []).catch(() => {});
  }

  async function retryPending(tempId: string) {
    if (!accountPubkey || groupSendBlocked) return;
    if (isProximity && (!proximityOwnershipLoaded || proximityHistoryReadOnly)) return;
    let item = inFlight.find((candidate) => candidate.tempId === tempId);
    if (!item) return;
    // Re-stamp startedAt so the bubble jumps back to the bottom on retry.
    const startedAt = Math.floor(Date.now() / 1000);
    attachmentTransferStore
      .getState()
      .update(
        attachmentTransferKey(accountPubkey, tempId),
        'upload',
        UPLOAD_PREPARING_PERCENT,
        100,
      );
    markSendingPending(tempId, { startedAt, replyToId: item.replyToId });
    setPendingTailVersion((version) => version + 1);
    const controller = new AbortController();
    attachmentAbortControllersRef.current.set(tempId, controller);
    await pendingAttachmentSendService.prepareRetry(accountPubkey, tempId);
    const staged = await attachmentStagingRef.current.get(tempId);
    item =
      staged ??
      usePendingAttachmentsStore.getState().items.find((candidate) => candidate.tempId === tempId);
    if (!item) return;
    void uploadOnePending(
      {
        ...item,
        status: 'preparing',
        startedAt,
      },
      controller,
    );
  }

  function handleRetryPending(tempId: string) {
    void retryPending(tempId);
  }

  function handleStopPending(tempId: string) {
    pendingAttachmentSendService.pause(tempId);
  }

  function handleCancelPending(tempId: string) {
    pendingAttachmentSendService.cancel(tempId);
  }

  async function reportSaveResult(result: SaveResult, savesToLibrary: boolean) {
    if (result === 'denied') {
      await platform.confirmationDialog.notify({
        title: t('attach.save_permission'),
        okLabel: t('common.ok'),
      });
    } else if (result === 'failed') {
      await platform.confirmationDialog.notify({
        title: t('attach.save_failed'),
        okLabel: t('common.ok'),
      });
    } else if (result === 'saved' && savesToLibrary && !IS_ELECTRON) {
      await platform.confirmationDialog.notify({
        title: t('attach.saved'),
        okLabel: t('common.ok'),
      });
    }
  }

  /** Resolve and save an attachment to the platform-appropriate destination. */
  async function handleSaveAttachment(meta: FileAttachmentMeta, senderPubkey?: string) {
    const savesToLibrary =
      !!meta.mime && (meta.mime.startsWith('image/') || meta.mime.startsWith('video/'));
    const result = await saveAttachment(meta, { accountPubkey, senderPubkey });
    await reportSaveResult(result, savesToLibrary);
  }

  async function handleSavePendingUpload(pending: PendingAttachment) {
    const savesToLibrary = pending.mime.startsWith('image/') || pending.mime.startsWith('video/');
    const current =
      usePendingAttachmentsStore.getState().items.find((item) => item.tempId === pending.tempId) ??
      pending;
    const result = await saveLocalAttachment({
      uri: current.localUri,
      name: pending.name,
      mime: pending.mime,
    });
    await reportSaveResult(result, savesToLibrary);
  }

  function openMeasuredMenu(rect: BubbleRect, bubble: LiftedBubble) {
    const node = messageViewportRef.current;
    if (!node) {
      setMenuAnchor({ rect, bubble });
      return;
    }

    node.measureInWindow((_x, y, _w, h) => {
      const setAnchor = (occlusionBottom?: number) => {
        const viewport = resolveMessageContentViewport({
          containerTop: y,
          containerHeight: h,
          topInset,
          bottomInset:
            composerClearance +
            (composerInsets?.live.get() ?? 0) +
            (composerInsets?.rowExtra?.get() ?? 0),
          occlusionBottom,
        });
        setMenuAnchor({
          rect,
          bubble,
          ...viewport,
        });
      };

      // Relay relationship notices and the Nearby reconnect notice share this
      // measured occlusion boundary, so lifted messages and their action
      // surfaces never paint under either strip.
      const occluder = topOccluderRef.current;
      if (!occluder) {
        setAnchor();
        return;
      }
      occluder.measureInWindow((_barX, barY, _barW, barH) => setAnchor(barY + barH));
    });
  }

  function handleLongPress(message: MessageRow, rect: BubbleRect, bubble: LiftedBubble) {
    setPendingReplyTarget(null);
    setPendingMenuTarget(null);
    setMenuTarget(message);
    setLiftedTimedId(message.disappearAfterSeconds != null ? message.id : null);
    openMeasuredMenu(rect, bubble);
  }

  function handlePendingLongPress(
    pending: PendingAttachment,
    rect: BubbleRect,
    bubble: LiftedBubble,
  ) {
    setPendingReplyTarget(null);
    setMenuTarget(null);
    setPendingMenuTarget(pending);
    setLiftedTimedId(null);
    openMeasuredMenu(rect, bubble);
  }

  function closeMenu() {
    setMenuTarget(null);
    setPendingMenuTarget(null);
    setMenuAnchor(null);
  }

  function startReply(message: MessageRow) {
    setReplyingTo(message);
    setReplyFocusRequestVersion((version) => version + 1);
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // The forward page receives the original rumor kind/content/tags through an
  // ephemeral in-memory handoff, so attachments remain intact without bloating
  // the route URL.
  function openForwardPage(messages: ForwardMessage[]) {
    if (!accountPubkey || messages.length === 0) return;
    startForwardDraft({
      accountPubkey,
      sourceConversationKey: conversationKey,
      messages,
    });
    router.push('/forward');
  }

  function forwardSelected() {
    const order = new Map(windowRows.map((m, i) => [m.id, i] as const));
    const picked = windowRows
      .filter((m) => selectedIds.has(m.id) && m.disappearAfterSeconds == null)
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      .map((m) => ({ kind: m.kind, content: m.content, tags: m.tags }));
    if (picked.length === 0) return;
    openForwardPage(picked);
  }

  function canDeleteMessage(message: MessageRow): boolean {
    return (
      !isProximity &&
      !!accountPubkey &&
      !message.deleted &&
      (message.kind === KIND_CHAT || message.kind === KIND_FILE) &&
      (!isGroup || parseGroupAction(message.tags).status !== 'valid')
    );
  }

  function openMessageDeletion(targets: readonly MessageRow[], fromSelection: boolean) {
    setDeletion({ targets, fromSelection });
    setDeleteForEveryone(false);
    setDeletionOpen(true);
  }

  const selectedMessages =
    selectionMode && selectedIds.size > 0
      ? messages.filter((message) => selectedIds.has(message.id))
      : [];
  const canDeleteSelection =
    selectedMessages.length > 0 &&
    selectedMessages.length === selectedIds.size &&
    selectedMessages.every(canDeleteMessage);

  function deleteSelected() {
    if (canDeleteSelection) openMessageDeletion(selectedMessages, true);
  }

  function getReactionContext(message: MessageRow) {
    if (
      !accountPubkey ||
      message.accountPubkey !== accountPubkey ||
      message.conversationKey !== conversationKey
    )
      return null;
    if (isProximity && (!proximityOwnershipLoaded || proximityHistoryReadOnly)) return null;
    return { accountPubkey, target: { deliveryKind, conversationKey, group: isGroup } } as const;
  }

  async function addReaction(message: MessageRow, emoji: string | CustomEmoji) {
    const context = getReactionContext(message);
    if (!context) return;
    const key = quickReactionKey(emoji);
    const alreadyReacted = reactionsByMessageId[message.id]?.some(
      (reaction) =>
        reaction.selfReacted && quickReactionKey(reaction.customEmoji ?? reaction.emoji) === key,
    );
    if (alreadyReacted) return;

    try {
      // A new reaction graduates the request out of the inbox gate.
      onGraduate();
      await conversationSendService.sendReaction({
        ...context,
        targetMessageId: message.id,
        emoji,
      });
      recoverProximityDelivery();
    } catch {
      showToast(t('delivery.failed'), { variant: 'error', target: 'detail' });
    }
  }

  function handleReactFromMenu(emoji: QuickReaction) {
    if (menuTarget) setPendingReaction({ target: menuTarget, emoji });
    closeMenu();
  }

  /** "⋯" in the pill: wait for the lifted copy to finish closing before the
   * full emoji picker can change focus and move its source message. Keeps
   * `menuTarget` as the reaction target. */
  function handleOpenEmojiPicker(anchor?: EmojiPickerPopoverAnchor) {
    const pointer = menuAnchor?.rect.pointer;
    const resolvedAnchor =
      anchor ??
      (IS_ELECTRON && pointer ? { x: pointer.x, y: pointer.y, width: 0, height: 0 } : undefined);
    setMenuAnchor(null);
    setPendingPickerAnchor(resolvedAnchor ?? null);
    setPendingPicker(true);
  }

  function openMessageDetail(id: string) {
    if (deletedMessageIds.has(id)) return;
    const target = displayMessages.find((message) => message.id === id);
    setDetailTimedId(target?.disappearAfterSeconds != null ? id : null);
    setDetailRumorId(id);
  }

  /** Fired once the action menu has fully closed + unmounted — now safe to mutate
   * the row (react) or present another modal (picker) without the lifted copy
   * still on screen. */
  function handleMenuClosed() {
    setLiftedTimedId(null);
    if (pendingReplyTarget) {
      const target = pendingReplyTarget;
      setPendingReplyTarget(null);
      startReply(target);
    }
    if (pendingReaction) {
      const { target, emoji } = pendingReaction;
      setPendingReaction(null);
      void addReaction(target, emoji);
    }
    if (pendingPicker) {
      setPendingPicker(false);
      setEmojiPickerAnchor(pendingPickerAnchor);
      setPendingPickerAnchor(null);
      setEmojiPickerMounted(true);
      setEmojiPickerOpen(true);
    }
    if (pendingDeletion) {
      setPendingDeletion(null);
      openMessageDeletion([pendingDeletion], false);
    }
    if (pendingDetailId) {
      const id = pendingDetailId;
      setPendingDetailId(null);
      openMessageDetail(id);
    }
    if (pendingSelectId) {
      const id = pendingSelectId;
      setPendingSelectId(null);
      setSelectedIds(new Set([id]));
      // Let the menu-dismiss frame paint before the virtualized list mounts its
      // lightweight selection chrome across buffered rows.
      startTransition(() => setSelectionMode(true));
    }
    if (pendingForwardMessages) {
      const messages = pendingForwardMessages;
      setPendingForwardMessages(null);
      openForwardPage(messages);
    }
    if (pendingPackPickerEmoji) {
      const emoji = pendingPackPickerEmoji;
      setPendingPackPickerEmoji(null);
      pendingPackEditorRef.current = null;
      setPackPickerEmoji(emoji);
      setPackPickerVisible(true);
    }
    if (pendingCopyAttachment) {
      const attachment = pendingCopyAttachment;
      const pendingId = 'localUri' in attachment ? attachment.tempId : null;
      if (pendingId) {
        setCopyingPendingCounts((counts) => {
          const next = new Map(counts);
          next.set(pendingId, (next.get(pendingId) ?? 0) + 1);
          return next;
        });
      }
      setPendingCopyAttachment(null);
      const operation =
        'localUri' in attachment
          ? (async () => {
              // The menu may retain a pre-staging blob URL that has since been
              // revoked. The cleanup lease retains this durable pending source.
              await attachmentStagingRef.current.get(attachment.tempId);
              const current = usePendingAttachmentsStore
                .getState()
                .items.find((item) => item.tempId === attachment.tempId);
              if (!current) throw new Error('Pending attachment unavailable');
              await copyLocalAttachment({
                uri: current.localUri,
                mime: current.mime,
                name: current.name,
              });
            })()
          : copyAttachment(attachment.meta, {
              accountPubkey,
              senderPubkey: attachment.senderPubkey,
            });
      void operation
        .then(
          () => showToast(t('common.copied'), { target: 'detail' }),
          () => showToast(t('attach.copy_failed'), { variant: 'error', target: 'detail' }),
        )
        .finally(() => {
          if (!pendingId) return;
          setCopyingPendingCounts((counts) => {
            const next = new Map(counts);
            const remaining = (next.get(pendingId) ?? 1) - 1;
            if (remaining > 0) next.set(pendingId, remaining);
            else next.delete(pendingId);
            return next;
          });
        });
    }
    if (pendingSaveUpload) {
      const upload = pendingSaveUpload;
      setPendingSaveUpload(null);
      void handleSavePendingUpload(upload);
    }
  }

  function handleEmojiPicked(emoji: string | CustomEmoji) {
    const target = menuTarget;
    setEmojiPickerOpen(false);
    setMenuTarget(null);
    if (target) void addReaction(target, emoji);
  }

  function editPackWithEmoji(coordinate?: string) {
    if (!packPickerEmoji) return;
    pendingPackEditorRef.current = { emoji: packPickerEmoji, coordinate };
    setPackPickerVisible(false);
  }

  function handlePackPickerClosed() {
    const pending = pendingPackEditorRef.current;
    pendingPackEditorRef.current = null;
    setPackPickerEmoji(null);
    if (!pending) return;
    router.push({
      pathname: '/emoji-pack-editor',
      params: {
        ...(pending.coordinate ? { coordinate: pending.coordinate } : {}),
        emojiShortcode: pending.emoji.shortcode,
        emojiUrl: pending.emoji.url,
      },
    });
  }

  async function handleTapReaction(message: MessageRow, reaction: ReactionAggregate) {
    if (!reaction.selfReacted) {
      await addReaction(message, reaction.customEmoji ?? reaction.emoji);
      return;
    }
    const context = getReactionContext(message);
    if (!context || !reaction.selfReactionId) return;

    try {
      await conversationSendService.retractReaction({
        ...context,
        reactionId: reaction.selfReactionId,
      });
      recoverProximityDelivery();
    } catch {
      showToast(t('chat.reaction_retract_failed'), { variant: 'error', target: 'detail' });
    }
  }

  // The message backing the detail sheet (open only while detailRumorId is set).
  // Declared before the early return below so this Hook is always called, in the
  // same order every render (react-hooks/rules-of-hooks).
  const detailMessage = useMemo(
    () => (detailRumorId ? (messages.find((m) => m.id === detailRumorId) ?? null) : null),
    [detailRumorId, messages],
  );

  function resendMessage(rumorId: string) {
    if (!accountPubkey) return;
    const operation = isProximity
      ? proximityService.resendMessage({ accountPubkey, peerPubkey: conversationKey, rumorId })
      : dmService.resendMessage({ accountPubkey, rumorId });
    void operation.catch(() =>
      showToast(t('delivery.failed'), { variant: 'error', target: 'detail' }),
    );
  }

  if (!accountPubkey) return null;

  const replySenderDisplayName = replyingTo
    ? (
        isProximity
          ? replyingTo.senderPubkey !== conversationKey
          : replyingTo.senderPubkey === messageSelfPubkey
      )
      ? t('common.you')
      : proximityPeerDisplayName ||
        resolveDisplayName(replyingTo.senderPubkey, {
          petname: replyingToSenderContact?.petname,
          displayName: replyingToSenderProfile?.displayName,
          name: replyingToSenderProfile?.name,
        })
    : '';

  // The attachment behind the long-pressed bubble, if any. Every attachment is
  // saveable; its MIME type determines photo library versus file destination.
  const targetAttachment =
    menuTarget?.kind === 15 ? findFileMeta(menuTarget.content, menuTarget.tags) : null;
  const targetAttachmentSender =
    targetAttachment && menuTarget ? menuTarget.senderPubkey : undefined;
  const menuSingleCustomEmoji = menuTarget ? singleCustomEmojiFromMessage(menuTarget) : null;

  // Action-menu rows for the long-pressed message. Reply is unavailable for
  // read-only Nearby history. Copy follows platform content capabilities; Save
  // is attachment-only, and Info is available for every message.
  const attachmentCopyAction: MessageMenuAction[] =
    (pendingMenuTarget || targetAttachment) &&
    platform.clipboard.canCopyAttachment((pendingMenuTarget || targetAttachment)?.mime)
      ? [
          {
            key: 'copy',
            label: t('chat.actions.copy'),
            icon: <Copy size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
            onPress: () => {
              if (pendingMenuTarget) setPendingCopyAttachment(pendingMenuTarget);
              else if (targetAttachment)
                setPendingCopyAttachment({
                  meta: targetAttachment,
                  senderPubkey: targetAttachmentSender,
                });
              closeMenu();
            },
          },
        ]
      : [];
  const canDeleteForEveryone =
    !!accountPubkey &&
    !!deletion &&
    deletion.targets.every((target) => target.senderPubkey === accountPubkey) &&
    deletion.targets.some((target) =>
      getPTags(target.tags).some((pubkey) => pubkey !== accountPubkey),
    );
  const deletionCount = deletion?.targets.length ?? 0;
  const deletionPeerProfile =
    canDeleteForEveryone && !isGroup ? getSessionCachedProfile(conversationKey) : null;
  const deletionPeerContact =
    canDeleteForEveryone && !isGroup && accountPubkey
      ? getSessionCachedContact(accountPubkey, conversationKey)
      : null;
  const deletionPeerName = resolveName({
    petname: deletionPeerContact?.petname,
    displayName: deletionPeerProfile?.displayName,
    name: deletionPeerProfile?.name,
  });

  async function confirmMessageDeletion() {
    if (
      !accountPubkey ||
      !deletion ||
      deletingMessage ||
      deletion.targets.some((target) => target.accountPubkey !== accountPubkey)
    )
      return;
    setDeletingMessage(true);
    try {
      const ids = deletion.targets.map((target) => target.id);
      const forEveryone = canDeleteForEveryone && deleteForEveryone;
      if (ids.length === 1) await dmService.deleteMessage(accountPubkey, ids[0], forEveryone);
      else await dmService.deleteMessages(accountPubkey, ids, forEveryone);
      if (deletion.fromSelection) {
        setSelectionMode(false);
        setSelectedIds(new Set());
      }
      setDeletionOpen(false);
    } catch {
      showToast(t('chat.message_delete.failed'), { variant: 'error', target: 'detail' });
    } finally {
      setDeletingMessage(false);
    }
  }

  const menuActions: MessageMenuAction[] = pendingMenuTarget
    ? [
        ...attachmentCopyAction,
        {
          key: 'save',
          label: t('chat.actions.save'),
          icon: <Download size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
          onPress: () => {
            const upload = pendingMenuTarget;
            if (upload) setPendingSaveUpload(upload);
            closeMenu();
          },
        },
      ]
    : menuTarget
      ? [
          ...(!proximityHistoryReadOnly
            ? [
                {
                  key: 'reply',
                  label: t('chat.actions.reply'),
                  icon: <Reply size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
                  onPress: () => {
                    const target = menuTarget;
                    if (target) setPendingReplyTarget(target);
                    closeMenu();
                  },
                } as MessageMenuAction,
              ]
            : []),
          ...(menuTarget.kind !== 15 &&
          menuTarget.content.trim().length > 0 &&
          !menuSingleCustomEmoji
            ? [
                {
                  key: 'copy',
                  label: t('chat.actions.copy'),
                  icon: <Copy size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
                  onPress: () => {
                    const text = menuTarget?.content ?? '';
                    closeMenu();
                    void copyText(text);
                  },
                } as MessageMenuAction,
              ]
            : []),
          ...attachmentCopyAction,
          ...(menuTarget.senderPubkey === messageSelfPubkey && !proximityHistoryReadOnly
            ? [
                {
                  key: 'resend',
                  label: t('delivery.resend'),
                  icon: <RotateCw size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
                  onPress: () => {
                    const id = menuTarget.id;
                    closeMenu();
                    resendMessage(id);
                  },
                } as MessageMenuAction,
              ]
            : []),
          ...(targetAttachment
            ? [
                {
                  key: 'save',
                  label: t('chat.actions.save'),
                  icon: <Download size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
                  onPress: () => {
                    closeMenu();
                    void handleSaveAttachment(targetAttachment, targetAttachmentSender);
                  },
                } as MessageMenuAction,
              ]
            : []),
          ...(menuSingleCustomEmoji
            ? [
                {
                  key: 'add-to-emoji-pack',
                  label: t('emoji.add_to_pack'),
                  icon: <SmilePlus size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
                  onPress: () => {
                    const emoji = menuSingleCustomEmoji;
                    if (emoji) setPendingPackPickerEmoji(emoji);
                    closeMenu();
                  },
                } as MessageMenuAction,
              ]
            : []),
          ...(menuTarget.disappearAfterSeconds == null
            ? [
                {
                  key: 'forward',
                  label: t('chat.actions.forward'),
                  icon: <Forward size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
                  onPress: () => {
                    const target = menuTarget;
                    if (target) {
                      setPendingForwardMessages([
                        {
                          kind: target.kind,
                          content: target.content,
                          tags: target.tags,
                        },
                      ]);
                    }
                    closeMenu();
                  },
                } as MessageMenuAction,
              ]
            : []),
          {
            key: 'select',
            label: t('chat.actions.select'),
            icon: <ListChecks size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
            onPress: () => {
              const id = menuTarget?.id ?? null;
              closeMenu();
              // Defer entering selection mode until the menu's exit finishes
              // (handleMenuClosed), so the bubble shift doesn't race the lifted copy.
              if (id) setPendingSelectId(id);
            },
          },
          {
            key: 'info',
            label: t('chat.actions.info'),
            icon: <Info size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.text} />,
            onPress: () => {
              const id = menuTarget?.id ?? null;
              closeMenu();
              setPendingDetailId(id);
            },
          },
          ...(canDeleteMessage(menuTarget)
            ? [
                {
                  key: 'delete',
                  label: t('common.delete'),
                  destructive: true,
                  icon: <Trash2 size={MESSAGE_ACTION_MENU_ICON_SIZE} color={c.danger} />,
                  onPress: () => {
                    setPendingDeletion(menuTarget);
                    closeMenu();
                  },
                },
              ]
            : []),
        ]
      : [];

  // Six configured slots and a handful of aggregates: keeping this local avoids
  // introducing hooks below the screen's loading early-return branches.
  const quickReactionKeys = new Set(menuQuickEmojis.map(quickReactionKey));
  const reactedReactionKeys = menuTarget
    ? (reactionsByMessageId[menuTarget.id] ?? [])
        .filter((reaction) => reaction.selfReacted)
        .map((reaction) => quickReactionKey(reaction.customEmoji ?? reaction.emoji))
        .filter((reactionKey) => quickReactionKeys.has(reactionKey))
    : [];

  const composerReplyTo = replyingTo
    ? {
        senderName: replySenderDisplayName,
        contentPreview: deletedMessageIds.has(replyingTo.id)
          ? t('chat.message_delete.deleted')
          : replyingTo.disappearAfterSeconds != null
            ? t('chat.disappearing.title')
            : replyingTo.kind === 15
              ? attachmentLabel(replyingTo.tags, attachmentLabels)
              : replyingTo.content,
      }
    : null;
  const composerGateStatus = resolveChatComposerGate({
    isProximity,
    proximityHistoryReadOnly,
    isGroup,
    groupReadOnly,
    dmStatus: dmSupport.status,
  });

  return (
    <>
      <ChatComposerBinding
        controllerRef={composerControllerRef}
        onModelChange={onComposerModelChange}
        onControllerAttach={onComposerControllerAttach}
        onControllerDetach={onComposerControllerDetach}
        controller={{
          send: handleSend,
          pickAttachment: launchPicker,
          sendVoice: handleSendVoice,
          cancelReply: () => setReplyingTo(null),
          focusReply: () => {
            if (replyingTo && !deletedMessageIds.has(replyingTo.id))
              messageListRef.current?.scrollToMessage(replyingTo);
          },
          openUnsupported: () => setShowUnsupported(true),
        }}
        model={{
          groupMembershipPending,
          attachmentSources,
          supportsVoice,
          commandContext:
            !isProximity && !isGroup
              ? {
                  kind: 14,
                  pubkey: accountPubkey,
                  tags: [
                    ...counterparties.map((peer) => ['p', peer]),
                    ...(replyingTo ? [['e', replyingTo.id]] : []),
                    ...(conversation?.name ? [['subject', conversation.name]] : []),
                  ],
                }
              : undefined,
          replyTo: composerReplyTo,
          focusRequestVersion: replyFocusRequestVersion,
          gateStatus: composerGateStatus,
        }}
      />
      {/* The composer overlays the timeline. Mobile composer motion drives the timeline position. */}
      {/* Controls inside the captured timeline must not sample the timeline itself. */}
      <ChromeBlurTarget.Provider value={undefined}>
        <ChatBackdropSource ref={backdropSourceRef} collapsable={false} style={{ flex: 1 }}>
          {supportsChromeBlurTarget ? (
            <>
              <View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: c.background, pointerEvents: 'none' },
                ]}
              />
              <ChatWallpaper
                accountPubkey={accountPubkey ?? ''}
                conversationKey={conversationKey}
              />
            </>
          ) : null}
          <MessageList
            ref={messageListRef}
            viewportRef={messageViewportRef}
            messages={isProximity && !messageSelfPubkey ? [] : displayMessages}
            composerSendEntrance={composerSendEntrance}
            pendingAttachments={inFlight}
            pendingTailVersion={pendingTailVersion}
            pendingFailureVersion={pendingFailureVersion}
            accountPubkey={accountPubkey}
            selfPubkey={messageSelfPubkey}
            proximity={isProximity}
            group={isGroup}
            peerDisplayName={proximityPeerDisplayName}
            conversationKey={conversationKey}
            // Hold silently until the local row resolves so request media never
            // fetches on the first frame, but only a confirmed request shows the
            // explicit load affordance.
            remoteContentMode={remoteContentMode}
            reactionsByMessageId={reactionsByMessageId}
            presentationsByMessageId={presentationsByMessageId}
            bubbleRenderItemsById={bubbleRenderItemsById}
            deliveriesByMessageId={deliveriesForDisplay}
            referencedById={referencedById}
            deletedMessageIds={deletedMessageIds}
            deferRemovalAnimations={deletion != null && (deletingMessage || !deletionOpen)}
            onLoadOlder={loadOlder}
            onLoadNewer={loadNewer}
            hasMore={hasMore}
            loadingOlder={loadingOlder}
            loadingNewer={loadingNewer}
            hasMoreNewer={hasMoreNewer}
            oldestBoundary={oldestBoundary}
            tailJumpVersion={tailJumpVersion}
            anchored={anchored}
            windowLoaded={windowLoaded}
            onFocusAnchor={focusAnchor}
            onJumpToTail={jumpToTail}
            focusMessageId={messageFocus?.id}
            focusRequestId={messageFocus?.requestId ?? undefined}
            unreadBoundaryOrderAt={unreadBoundary?.orderAt ?? null}
            unreadBoundaryId={unreadBoundary?.id ?? null}
            firstUnreadOrderAt={unreadBoundary?.firstUnreadOrderAt ?? null}
            firstUnreadId={unreadBoundary?.firstUnreadId ?? null}
            unreadCount={unreadBoundary?.count ?? 0}
            showNewMessageIndicators={unreadIndicatorsEnabled}
            onSwipeReply={proximityHistoryReadOnly ? undefined : startReply}
            onLongPress={handleLongPress}
            onLongPressPending={handlePendingLongPress}
            onTapReaction={proximityHistoryReadOnly ? () => {} : handleTapReaction}
            onShowDelivery={openMessageDetail}
            onStopPending={handleStopPending}
            onRetryPending={handleRetryPending}
            onCancelPending={handleCancelPending}
            selectionMode={selectionMode}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            composerInsets={composerInsets}
            composerOcclusionExtra={composerOcclusionExtra}
            bottomInset={composerClearance}
            topInset={topInset}
            liveDataEnabled={liveDataReady && routeActive}
            interactive={liveDataReady}
            onDisappearingMessagesVisible={
              isGroup || isProximity ? undefined : markDisappearingMessagesSeen
            }
          />
          {/* While the attachment tray is open, a tap anywhere on the messages
            closes it (like tapping to dismiss a keyboard). Transparent, only
            mounted while open so it never blocks normal list interaction. */}
          <ChatComposerPanelDismissOverlay />
        </ChatBackdropSource>
      </ChromeBlurTarget.Provider>
      {selectionMode ? (
        <SelectionActionBar
          count={selectedIds.size}
          onForward={forwardSelected}
          forwardDisabled={
            selectedMessages.length !== selectedIds.size ||
            selectedMessages.some((row) => row.disappearAfterSeconds != null)
          }
          onDelete={isProximity ? undefined : deleteSelected}
          deleteDisabled={!canDeleteSelection}
        />
      ) : null}
      {liveDataReady ? (
        <>
          {deletion ? (
            <BottomSheet
              visible={deletionOpen}
              onClose={() => {
                if (!deletingMessage) setDeletionOpen(false);
              }}
              onClosed={() => setDeletion(null)}
              title={t(deletionCount > 1 ? 'common.delete' : 'chat.message_delete.title')}
              fixedFooter={
                <ActionRow
                  layout="horizontal"
                  dismiss={{
                    label: t('common.cancel'),
                    onPress: () => setDeletionOpen(false),
                    disabled: deletingMessage,
                  }}
                  confirm={{
                    label: t('common.delete'),
                    onPress: () => void confirmMessageDeletion(),
                    destructive: true,
                    loading: deletingMessage,
                  }}
                />
              }
            >
              <AppText variant="body" tone="muted">
                {deletionCount > 1
                  ? t('chat.selected_count', { count: deletionCount })
                  : t('chat.message_delete.description')}
              </AppText>
              {canDeleteForEveryone ? (
                <DeleteForEveryoneRow
                  group={isGroup}
                  peerName={deletionPeerName}
                  value={deleteForEveryone}
                  disabled={deletingMessage}
                  onValueChange={setDeleteForEveryone}
                />
              ) : null}
            </BottomSheet>
          ) : null}
          {pickedAttachments.length > 0 &&
          (!isProximity || (proximityOwnershipLoaded && !proximityHistoryReadOnly)) ? (
            <AttachmentSendConfirmation
              visible={pickedConfirmationVisible}
              files={pickedConfirmationFiles}
              sendDisabled={groupSendBlocked}
              onClose={() => setPickedConfirmationVisible(false)}
              onClosed={() => setPickedAttachments([])}
              onConfirm={sendPickedAttachments}
              onRemoveFile={(index) => {
                if (pickedAttachments.length === 1) {
                  setPickedConfirmationVisible(false);
                  return;
                }
                setPickedAttachments((current) =>
                  current.filter((_, currentIndex) => currentIndex !== index),
                );
              }}
              onImageDimensions={(index, width, height) =>
                setPickedAttachments((current) => {
                  const item = current[index];
                  if (!item || (item.width === width && item.height === height)) return current;
                  const next = current.slice();
                  next[index] = { ...item, width, height };
                  return next;
                })
              }
            />
          ) : null}
          {composerFiles.length > 0 &&
          (!isProximity || (proximityOwnershipLoaded && !proximityHistoryReadOnly)) ? (
            <AttachmentSendConfirmation
              visible
              files={composerConfirmationFiles}
              sendDisabled={groupSendBlocked}
              onClose={() => {
                discardTemporaryComposerFiles(composerFiles);
                setComposerFiles([]);
              }}
              onConfirm={sendComposerFiles}
              onRemoveFile={(index) =>
                setComposerFiles((current) => {
                  const removed = current[index];
                  if (removed) discardTemporaryComposerFiles([removed]);
                  return current.filter((_, currentIndex) => currentIndex !== index);
                })
              }
              onImageDimensions={(index, width, height) =>
                setComposerFiles((current) => {
                  const item = current[index];
                  if (!item || (item.width === width && item.height === height)) return current;
                  const next = current.slice();
                  next[index] = { ...item, width, height };
                  return next;
                })
              }
            />
          ) : null}
          {!expiredMenu ? (
            <MessageActionMenu
              visible={!!menuAnchor}
              rect={menuAnchor?.rect ?? null}
              bubble={menuAnchor?.bubble ?? null}
              contentTop={menuAnchor?.contentTop}
              contentBottom={menuAnchor?.contentBottom}
              quickEmojis={menuQuickEmojis}
              reactedReactionKeys={reactedReactionKeys}
              onReact={handleReactFromMenu}
              onMore={handleOpenEmojiPicker}
              actions={menuActions}
              onClose={closeMenu}
              onClosed={handleMenuClosed}
              skipCloseAnimation={pendingPicker}
              hideReactions={proximityHistoryReadOnly}
            />
          ) : null}
          <AddEmojiToPackSheet
            visible={packPickerVisible}
            emoji={packPickerEmoji}
            packs={ownedEmojiPacks}
            loaded={emojiCollection.loaded}
            onClose={() => setPackPickerVisible(false)}
            onClosed={handlePackPickerClosed}
            onSelectPack={(coordinate) => editPackWithEmoji(coordinate)}
            onCreatePack={() => editPackWithEmoji()}
          />
          {emojiPickerMounted ? (
            <EmojiPickerSheet
              visible={emojiPickerOpen}
              popoverAnchor={emojiPickerAnchor ?? undefined}
              customPacks={emojiCollection.packs}
              standaloneCustomEmojis={emojiCollection.standalone}
              onClose={() => {
                setEmojiPickerOpen(false);
                setMenuTarget(null);
              }}
              onClosed={() => setEmojiPickerMounted(false)}
              onSelect={handleEmojiPicked}
            />
          ) : null}
          <DmUnsupportedSheet
            visible={showUnsupported && dmSupport.status !== 'local'}
            status={dmSupport.status}
            missingEncryptionKey={dmSupport.missingEncryptionKey}
            missingRelays={dmSupport.missingRelays}
            onRecheck={dmSupport.recheck}
            onClose={() => setShowUnsupported(false)}
          />
          {accountPubkey ? (
            <ShareConfirmSheet
              visible={cardSheetOpen}
              onClose={() => setCardSheetOpen(false)}
              preview={<ForwardPreview messages={cardPreviewMessages} />}
              recipients={[cardShareTarget]}
              sending={false}
              onConfirm={sendContactCard}
            />
          ) : null}
          {!expiredDetail ? (
            <MessageDetailSheet
              accountPubkey={accountPubkey}
              rumorId={
                detailRumorId && !deletedMessageIds.has(detailRumorId) ? detailRumorId : null
              }
              rumor={detailMessage?.rumor ?? null}
              expiresAt={detailMessage?.expiresAt ?? null}
              isSelf={
                detailMessage
                  ? isProximity
                    ? detailMessage.senderPubkey !== conversationKey
                    : detailMessage.senderPubkey === messageSelfPubkey
                  : false
              }
              sourceRelays={
                !isProximity && detailMessage && detailMessage.senderPubkey !== messageSelfPubkey
                  ? // Persisted snapshot ∪ relays that have delivered this wrap since
                    // (the live set keeps growing as a peer's relays redeliver).
                    Array.from(
                      new Set([
                        ...(detailMessage.sourceRelays ?? []),
                        ...dmService.getReceivedFromRelays(detailMessage.id),
                      ]),
                    )
                  : null
              }
              transport={isProximity ? 'proximity' : 'relay'}
              onRetryAll={
                proximityHistoryReadOnly
                  ? undefined
                  : () => {
                      if (detailRumorId) {
                        resendMessage(detailRumorId);
                      }
                    }
              }
              onClose={() => setDetailRumorId(null)}
            />
          ) : null}
          {isProximity ? (
            <NearbyOutgoingRequestSheet
              peerPubkey={conversationKey}
              awaitingRequest={manualReconnectPending}
            />
          ) : null}
          <PhotoCaptureModal
            visible={photoCaptureOpen}
            permissionDeniedMessage={t('attach.camera_permission')}
            accessibilityLabel={t('common.take_photo')}
            onClose={() => {
              setPhotoCaptureOpen(false);
              const photo = capturedPhotoRef.current;
              capturedPhotoRef.current = null;
              if (photo) {
                setPickedAttachments([photo]);
                setPickedConfirmationVisible(true);
              }
            }}
            onCaptured={(photo) => {
              capturedPhotoRef.current = {
                uri: photo.uri,
                mime: photo.mimeType,
                width: photo.width,
                height: photo.height,
              };
            }}
            quality={1}
          />
        </>
      ) : null}
    </>
  );
}

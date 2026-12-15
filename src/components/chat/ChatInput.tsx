import { usePageGutter } from '@/hooks/use-header-top-inset';
import { CommandSuggestions, commandSuggestionsHeight } from './CommandSuggestions';
import { ComposerSendButton } from './ComposerSendButton';
import { useCommands } from '@/hooks/use-commands';
import { useCommandCompletion } from '@/hooks/use-command-completion';
import type { CommandContext } from '@/lib/nostr/commands';
import { Keyboard as KeyboardIcon } from '@solar-icons/react-native/category/devices/Linear/Keyboard';
import { Microphone as Mic } from '@solar-icons/react-native/category/video/Linear/Microphone';
import { SmileCircle as Smile } from '@solar-icons/react-native/category/faces/Linear/SmileCircle';
import { KeyboardController, useKeyboardHandler } from 'react-native-keyboard-controller';
import {
  type ReactNode,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Keyboard,
  type NativeSyntheticEvent,
  StyleSheet,
  TextInput,
  type TextInputKeyPressEventData,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  type SharedValue,
  withTiming,
  ZoomIn,
  ZoomOut,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { ChatComposerFeedbackSlot } from '@/components/chat/ChatComposerFeedbackSlot';
import { AppText } from '@/components/common/AppText';
import { IconButton } from '@/components/common/IconButton';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { FloatingMaterial, GlassSurface } from '@/components/common/FloatingMaterial';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import Plus from 'lucide-react-native/icons/plus';
import { CustomEmojiImage } from '@/components/emoji/CustomEmojiImage';
import { useCustomEmojis } from '@/hooks/use-custom-emojis';
import { useElectronComposerEscape } from '@/hooks/use-electron-composer-escape';
import { useElectronComposerFilePaste } from '@/hooks/use-electron-composer-file-paste';
import { useElectronComposerTypingFocus } from '@/hooks/use-electron-composer-typing-focus';
import { useIsRTL } from '@/i18n/direction';
import { classifyMessageSendFailure } from '@/lib/chat/message-send-error';
import { impact } from '@/lib/haptics';
import { useComposerBottomInset } from '@/hooks/use-composer-bottom-inset';
import { normalizeBareNostrUris } from '@/lib/nostr/normalize-content';
import type { CustomEmoji } from '@/lib/nostr/custom-emoji';
import type { ComposerFile } from '@/lib/attachments/composer-file';
import { DESKTOP_OS, IS_ANDROID, IS_ELECTRON, IS_IOS, IS_MOBILE, IS_WEB } from '@/lib/platform';
import { usesOpaqueFloatingMaterial } from '@/theme/floating-material';
import {
  markChatComposerMounted,
  markChatInputFocus,
  markChatInputPress,
  markChatKeyboardEvent,
  markChatPanelCommit,
  markChatPanelRequest,
} from '@/lib/perf/chat-open';
import { useActiveAccount } from '@/stores/active-account.store';
import { useChatPrefsStore } from '@/stores/chat-prefs.store';
import { useDraftsStore } from '@/stores/drafts.store';
import { showToast } from '@/stores/toast.store';
import { iconStrokeWidth } from '@/theme/icons';
import { useFloatingSeparatorColor } from '@/theme/floating-separator';
import {
  bottomBarHeight,
  emojiSize,
  radius,
  spacing,
  typography,
  uiDensity,
  useEffectiveColorScheme,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';

import { AttachmentPanel, attachmentPanelHeight, type AttachmentSource } from './AttachmentPanel';
import { ComposerAttachmentMenu } from './ComposerAttachmentMenu';
import { useChatComposerPanel } from './chat-composer-panel-context';
import {
  composerKeyboardOccupiedHeight,
  type ComposerInsets,
  type ComposerKeyboardTransition,
  interpolateComposerPanelToKeyboard,
  resolveComposerEmojiHeight,
  scheduleComposerPanelWorkAfterPaint,
  syncComposerKeyboardFallback,
} from './composer-panel-scheduling';
import { useRailBackground } from '@/components/common/RailBackground';
import { ComposerPanelMaterial, composerPanelCorners } from './ComposerPanelMaterial';
import { ComposerEmojiPickerPanel } from './ComposerEmojiPickerPanel';
import type { EmojiPickerPopoverAnchor } from './EmojiPickerSheet';
import { QuotedReply } from './QuotedReply';
import { VoiceRecorderBar, type VoicePayload } from './VoiceRecorderBar';
import {
  type DesktopTextInputKeyEvent,
  shouldSendOnDesktopKeyPress,
} from './desktop-send-shortcut';

const LazyEmojiPickerSheet = lazy(() =>
  import('./EmojiPickerSheet').then((module) => ({ default: module.EmojiPickerSheet })),
);

type Props = {
  /** Non-blocking feedback above the composer, inside its keyboard-safe bounds. */
  aboveInput?: ReactNode;
  commandPeer?: string;
  commandContext?: CommandContext;
  /** Called with trimmed, non-empty message text. Relay mode also normalizes bare NIP-19 identifiers. */
  onSend: (text: string, customEmojis: CustomEmoji[]) => Promise<void> | void;
  /** Pick an attachment source from the inline tray; absent hides the `+`. */
  onPickAttachment?: (source: AttachmentSource) => void;
  /** Electron-only file payloads pasted anywhere in the active conversation.
   * Ordinary text paste stays with the focused editor. */
  onPasteFiles?: (files: ComposerFile[]) => void;
  /** Sources supported by this conversation transport. */
  attachmentSources?: readonly AttachmentSource[];
  /** Record + send a voice message; absent hides the mic. */
  onSendVoice?: (payload: VoicePayload) => void;
  /** Quote shown inside the input box while composing a reply (with a cancel
   * button); null when not replying. */
  replyTo?: { senderName: string; contentPreview: string } | null;
  /** Jump to the message currently quoted in the composer. */
  onPressReply?: () => void;
  onCancelReply?: () => void;
  /** Changes whenever an explicit reply action should restore input focus. */
  focusRequestVersion?: number;
  /** Keep the draft's layout while message access is being checked. */
  checking?: boolean;
  /** Keep the regular appearance while local group membership loads. */
  groupMembershipPending?: boolean;
  /** Conversation key this composer drafts for. The unsent text is persisted
   * under it (so the conversation list shows a "Draft" preview and it survives
   * leaving / restarting) and seeded back when the chat reopens. */
  draftKey?: string;
  /** Delay collection subscription/local cache reads until the route transition
   * finishes while still rendering a fully interactive text field immediately. */
  liveDataEnabled?: boolean;
  composerInsets?: ComposerInsets;
  composerOcclusionExtra?: SharedValue<number>;
};

type ComposerPanelMode = 'attachments' | 'emoji';

// The text field auto-grows from one line up to this many lines, then scrolls.
const INPUT_LINE_HEIGHT = typography.body.lineHeight;
const INPUT_MAX_HEIGHT = INPUT_LINE_HEIGHT * 5;
const COMPOSER_PANEL_MIN_HEIGHT = 330;
const COMPOSER_PANEL_MAX_HEIGHT = 350;
const COMPOSER_PANEL_SCREEN_RATIO = 0.385;
// The composer already supplies part or all of the gap below its controls.
const COMPOSER_PANEL_OFFSET = IS_MOBILE ? spacing.sm - uiDensity.composerPaddingBottom : 0;
const COMPOSER_ACTION_SIZE = uiDensity.composerActionSize;
const COMPOSER_ICON_SIZE = IS_ELECTRON ? uiDensity.headerActionIconSize : 20;
const COMPOSER_ACTION_GLYPH_ENTER = FadeIn.duration(110)
  .withInitialValues({ opacity: 0.55 })
  .reduceMotion(ReduceMotion.System);
const COMPOSER_PLUS_ICON_SIZE = IS_ELECTRON ? COMPOSER_ICON_SIZE : 22;
const COMPOSER_RADIUS = COMPOSER_ACTION_SIZE / 2;
const INPUT_ACTION_SIZE = IS_ELECTRON ? COMPOSER_ACTION_SIZE - spacing.xs * 2 : spacing['2xl'];
const INPUT_ACTION_BOTTOM = (COMPOSER_ACTION_SIZE - INPUT_ACTION_SIZE) / 2;
const INPUT_ACTION_INSET = IS_ANDROID ? INPUT_ACTION_BOTTOM : spacing.xs;
const INPUT_CONTENT_INSET = 14;
const INPUT_ACTION_RESERVE = INPUT_ACTION_INSET + INPUT_ACTION_SIZE + spacing.sm;

// Shortcode suggestions above the field: the whole draft must stay a short,
// single token (no whitespace) to keep matching, and only the first few
// matches are offered.
const SUGGESTION_DEBOUNCE_MS = 200;
const SUGGESTION_MAX_CHARS = 5;
const SUGGESTION_LIMIT = 4;
// The suggestion strip floats over the message list: its fixed height is
// folded back into the composer's negative top margin, so it appears above
// the input bar without ever reflowing the list (and stays inside the
// composer's bounds, which Android touch dispatch requires). The height is
// the card (artwork + cell and card padding) plus the air below it.
const SUGGESTION_STRIP_HEIGHT = emojiSize.composerSuggestionImage + spacing.xs * 5;
const COMPOSER_PANEL_EASE = Easing.out(Easing.cubic);

export function ChatInput({
  aboveInput,
  commandPeer,
  commandContext,
  onSend,
  onPickAttachment,
  onPasteFiles,
  attachmentSources = [],
  onSendVoice,
  replyTo,
  onPressReply,
  onCancelReply,
  focusRequestVersion,
  checking = false,
  groupMembershipPending = false,
  draftKey,
  liveDataEnabled = true,
  composerInsets,
  composerOcclusionExtra,
}: Props) {
  const disabled = groupMembershipPending || checking;
  const { t } = useTranslation();
  const isRTL = useIsRTL();
  const c = useThemeColors();
  const colorScheme = useEffectiveColorScheme();
  const surfaceShadow = useSurfaceShadow();
  const insets = useSafeAreaInsets();
  const { height: screenHeight, width: screenWidth } = useWindowDimensions();
  const [aboveInputHeight, setAboveInputHeight] = useState(0);
  const rail = useRailBackground();
  const gutter = usePageGutter();
  const [panelWidth, setPanelWidth] = useState(screenWidth);
  // Track every native keyboard-move event ourselves. The provider-level shared
  // values jump to the target at keyboard-start on iOS; per-frame handler values
  // preserve the real transition needed for a seamless panel handoff.
  const keyboardHeight = useSharedValue(0);
  const keyboardProgress = useSharedValue(0);
  const keyboardMoving = useSharedValue(false);
  const keyboardTransition = useSharedValue<ComposerKeyboardTransition>({
    completed: 0,
    completedAt: 0,
    targetOpen: null,
  });
  const keyboardSystemInset = useRef(insets.bottom);
  keyboardSystemInset.current = insets.bottom;
  const keyboardOccupiedHeight = useDerivedValue(() =>
    composerKeyboardOccupiedHeight(
      keyboardHeight.value,
      keyboardProgress.value,
      COMPOSER_PANEL_OFFSET,
    ),
  );
  const composerRowExtra = composerInsets?.rowExtra;
  const composerInset = composerInsets?.live;
  const settledComposerInset = composerInsets?.settled;
  const overlayComposer = composerInsets != null && !composerInsets.inline;
  useKeyboardHandler(
    {
      onStart: (event) => {
        'worklet';
        if (IS_ANDROID) {
          keyboardTransition.value = { ...keyboardTransition.value, targetOpen: event.height > 0 };
        }
        keyboardMoving.value = true;
      },
      onMove: (event) => {
        'worklet';
        keyboardMoving.value = true;
        keyboardHeight.value = event.height;
        keyboardProgress.value = event.progress;
      },
      onInteractive: (event) => {
        'worklet';
        keyboardMoving.value = true;
        keyboardHeight.value = event.height;
        keyboardProgress.value = event.progress;
      },
      onEnd: (event) => {
        'worklet';
        if (IS_ANDROID) {
          keyboardTransition.value = {
            completed: keyboardTransition.value.completed + 1,
            completedAt: Date.now(),
            targetOpen: null,
          };
        }
        keyboardHeight.value = event.height;
        keyboardProgress.value = event.progress;
        keyboardMoving.value = false;
      },
    },
    [],
  );
  useEffect(() => {
    if (!IS_ANDROID) return;
    // Multi-window can deliver final IME insets without a complete animation.
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const sync = (height: number) => {
      clearTimeout(settleTimer);
      const eventTime = Date.now();
      const completed = keyboardTransition.get().completed;
      scheduleOnUI(
        syncComposerKeyboardFallback,
        height,
        completed,
        eventTime,
        false,
        keyboardHeight,
        keyboardProgress,
        keyboardMoving,
        keyboardTransition,
      );
      // Give a normal native transition time to finish before taking over.
      settleTimer = setTimeout(() => {
        scheduleOnUI(
          syncComposerKeyboardFallback,
          height,
          completed,
          eventTime,
          true,
          keyboardHeight,
          keyboardProgress,
          keyboardMoving,
          keyboardTransition,
        );
      }, 450);
    };
    const show = Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) => {
      // React Native reports the IME height above system bars. The composer
      // moves from the edge-to-edge window bottom, so restore that inset.
      if (endCoordinates.height > 0) sync(endCoordinates.height + keyboardSystemInset.current);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => sync(0));
    return () => {
      clearTimeout(settleTimer);
      show.remove();
      hide.remove();
    };
  }, [keyboardHeight, keyboardProgress, keyboardMoving, keyboardTransition]);
  useLayoutEffect(
    () => () => {
      composerInset?.set(0);
      settledComposerInset?.set(0);
      composerRowExtra?.set(0);
    },
    [composerInset, settledComposerInset, composerRowExtra],
  );
  const inputRef = useRef<TextInput>(null);
  const attachmentButtonRef = useRef<View>(null);
  const emojiButtonRef = useRef<View>(null);
  const desktopPanelRequest = useRef(0);
  const [desktopAttachmentAnchor, setDesktopAttachmentAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [desktopEmojiAnchor, setDesktopEmojiAnchor] = useState<EmojiPickerPopoverAnchor | null>(
    null,
  );
  const [desktopEmojiMounted, setDesktopEmojiMounted] = useState(false);
  const [desktopEmojiVisible, setDesktopEmojiVisible] = useState(false);
  const accountPubkey = useActiveAccount((state) => state.activePubkey);
  const emojiCollection = useCustomEmojis(accountPubkey, liveDataEnabled);
  const customEmojiByShortcode = useMemo(() => {
    const map = new Map<string, CustomEmoji>();
    for (const emoji of emojiCollection.standalone) {
      if (!map.has(emoji.shortcode.toLowerCase())) map.set(emoji.shortcode.toLowerCase(), emoji);
    }
    for (const pack of emojiCollection.packs) {
      for (const emoji of pack.emojis) {
        if (!map.has(emoji.shortcode.toLowerCase())) map.set(emoji.shortcode.toLowerCase(), emoji);
      }
    }
    return map;
  }, [emojiCollection.packs, emojiCollection.standalone]);
  // Seed from the persisted draft for this conversation (once, at mount). Drafts
  // are loaded into the store at startup, so they're ready by the time a chat
  // opens. The value stays local (keystrokes don't re-render the list); the
  // store is written separately below.
  const [value, setValue] = useState(() =>
    draftKey ? (useDraftsStore.getState().drafts[draftKey] ?? '') : '',
  );
  const valueRef = useRef(value);
  valueRef.current = value;
  const [sending, setSending] = useState(false);
  const sendInFlight = useRef(false);
  useLayoutEffect(() => {
    if (draftKey) markChatComposerMounted(draftKey);
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey) return;
    const willShow = Keyboard.addListener('keyboardWillShow', () =>
      markChatKeyboardEvent(draftKey, 'willShow'),
    );
    const didShow = Keyboard.addListener('keyboardDidShow', () =>
      markChatKeyboardEvent(draftKey, 'didShow'),
    );
    return () => {
      willShow.remove();
      didShow.remove();
    };
  }, [draftKey]);
  // Draft actions are stable (zustand) — referencing them doesn't re-render here.
  const setDraft = useDraftsStore((s) => s.setDraft);
  const clearDraft = useDraftsStore((s) => s.clearDraft);
  const flushDraft = useDraftsStore((s) => s.flush);
  // Persist the latest draft when leaving the chat (composer unmount), bypassing
  // the store's debounce so navigating away never drops the last keystrokes.
  useEffect(() => {
    if (!draftKey) return;
    return () => flushDraft(draftKey);
  }, [draftKey, flushDraft]);
  useLayoutEffect(() => {
    // Electron conversations are keyboard-first. Focus on mount and whenever
    // navigation changes the active conversation without remounting this shell.
    // Mobile intentionally keeps its current behaviour so opening a chat never
    // raises the software keyboard.
    if (!IS_ELECTRON || checking) return;
    inputRef.current?.focus();
  }, [checking, draftKey]);
  // Triggering a reply focuses the field so the keyboard rises together with
  // the quote. The request version also handles choosing the same reply again.
  useEffect(() => {
    if (checking || !replyTo) return;
    inputRef.current?.focus();
    if (IS_ELECTRON || KeyboardController.isVisible()) return;

    // A native action-menu Modal may release its first responder after React
    // has already committed the reply. Restore it on the next task, once the
    // Modal teardown has reached the platform, so the software keyboard opens.
    const timer = setTimeout(() => KeyboardController.setFocusTo('current'), 0);
    return () => clearTimeout(timer);
  }, [checking, focusRequestVersion, replyTo]);
  // When on, the return key sends (`submitBehavior="submit"` →
  // onSubmitEditing). Touch inserts a line break by long-pressing Send;
  // Electron keeps the browser-native Shift+Enter newline.
  const enterToSend = useChatPrefsStore((s) => s.enterToSend);
  // Latest caret/selection, tracked from the input (read-only — we don't control
  // `selection` during normal typing, only transiently right after a programmatic
  // newline insert, so the caret lands after it without fighting the IME).
  const selectionRef = useRef({ start: 0, end: 0 });
  const [forcedSelection, setForcedSelection] = useState<
    { start: number; end: number } | undefined
  >(undefined);
  const commands = useCommands(commandPeer, commandContext, liveDataEnabled && !disabled);
  const completion = useCommandCompletion(
    commands,
    value,
    draftKey,
    (next) => {
      valueRef.current = next;
      setValue(next);
      if (draftKey) setDraft(draftKey, next);
      setForcedSelection({ start: next.length, end: next.length });
      selectionRef.current = { start: next.length, end: next.length };
      inputRef.current?.focus();
    },
    (text) => {
      void sendText(text);
    },
  );
  const commandMenuVisible = !checking && completion.matches.length > 0;
  const commandSeparatorColor = useFloatingSeparatorColor();
  const commandMenuHeight = commandMenuVisible
    ? commandSuggestionsHeight(completion.matches.length) + StyleSheet.hairlineWidth
    : 0;
  // Shortcode autocomplete: while the whole draft is a short, single token,
  // offer the first few matching custom emojis above the field. The draft
  // itself updates per keystroke; only the *matching* runs off this debounced
  // copy, so typing never pays for the scan synchronously.
  const [suggestionQuery, setSuggestionQuery] = useState(value);
  // The keyboard-raised suggestion (Electron: ArrowUp selects the first
  // match, plain Enter sends it). Cleared by the debounce below on any value
  // change — typed or programmatic.
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState<number | null>(null);
  useEffect(() => {
    const timeout = setTimeout(() => {
      setSuggestionQuery(value);
      setSelectedSuggestionIndex(null);
    }, SUGGESTION_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [value]);

  const emojiSuggestions = useMemo(() => {
    const raw = suggestionQuery;
    if (!raw || raw.length > SUGGESTION_MAX_CHARS || /\s/.test(raw)) return [];
    // A leading `:` is the message token syntax — strip it for matching so
    // `:cat` finds the same shortcodes as `cat`.
    const q = (raw.startsWith(':') ? raw.slice(1) : raw).toLowerCase();
    if (!q) return [];
    const matched: CustomEmoji[] = [];
    // The send path's shortcode map already carries the right order
    // (standalone first, then packs) and dedupes by shortcode.
    for (const emoji of customEmojiByShortcode.values()) {
      if (!emoji.shortcode.toLowerCase().includes(q)) continue;
      matched.push(emoji);
      if (matched.length === SUGGESTION_LIMIT) break;
    }
    return matched;
  }, [suggestionQuery, customEmojiByShortcode]);

  // Measured content height, driving the field's auto-grow (onContentSizeChange).
  const [contentHeight, setContentHeight] = useState(INPUT_LINE_HEIGHT);
  // The real rendered height of ONE line, calibrated as the smallest non-empty
  // content height we've measured. Used to size multi-line growth exactly: the
  // typography line-height overshoots what iOS actually renders, so multiplying
  // it by the line count left slack that iOS top-anchored (text looked high). The
  // measured unit times the line count matches the content, so it stays centred.
  const [lineUnit, setLineUnit] = useState(INPUT_LINE_HEIGHT);
  // While recording, the whole composer row is replaced by the voice recorder.
  const [recording, setRecording] = useState(false);
  const showingVoiceRecorder = !checking && recording && onSendVoice != null;
  useLayoutEffect(() => {
    if (showingVoiceRecorder) composerRowExtra?.set(0);
  }, [composerRowExtra, showingVoiceRecorder]);
  // Entering animations are for later mic/send and emoji/keyboard state changes.
  // Suppressing them on the initial mount keeps the route's first real composer
  // fully opaque while the native push is moving.
  const composerHasMounted = useRef(false);
  useEffect(() => {
    composerHasMounted.current = true;
  }, []);
  const [panelMode, setPanelMode] = useState<ComposerPanelMode>('attachments');
  const [emojiMounted, setEmojiMounted] = useState(false);
  // The provider keeps this volatile state below the chat's data component, so
  // opening composer chrome never re-runs message queries or list derivations.
  const { open: trayOpen, setOpen: setTrayOpen } = useChatComposerPanel();
  useLayoutEffect(() => {
    if (!checking) return;
    ++desktopPanelRequest.current;
    inputRef.current?.blur();
    setTrayOpen(false);
    setDesktopAttachmentAnchor(null);
    setDesktopEmojiMounted(false);
    setDesktopEmojiVisible(false);
    setRecording(false);
  }, [checking, setTrayOpen]);
  // Keep the heavy picker absent until its first real presentation. Its module
  // is preloaded by the chat shell; mounting the complete hidden tree in every
  // conversation adds entry and exit work even when the user never opens it.
  // Load the large Unicode catalog after the first custom-picker presentation.
  useEffect(() => {
    if (IS_ELECTRON || !emojiMounted || trayOpen || !liveDataEnabled) return;
    return scheduleComposerPanelWorkAfterPaint(() => {
      void import('./UnicodeEmojiPickerPanel');
      void import('@/lib/emoji/data');
    });
  }, [emojiMounted, liveDataEnabled, trayOpen]);
  const attachmentHeight = attachmentPanelHeight(
    panelWidth,
    insets.bottom,
    attachmentSources.length,
  );
  // Both slot heights include the clearance already used by the software keyboard.
  const attachmentSlotHeight = attachmentHeight + COMPOSER_PANEL_OFFSET;
  const fallbackEmojiHeight = Math.min(
    COMPOSER_PANEL_MAX_HEIGHT,
    Math.max(COMPOSER_PANEL_MIN_HEIGHT, Math.round(screenHeight * COMPOSER_PANEL_SCREEN_RATIO)),
  );
  const [emojiPanelSize, setEmojiPanelSize] = useState(() => ({
    height: fallbackEmojiHeight,
    screenHeight,
    screenWidth,
  }));
  const emojiHeight =
    emojiPanelSize.screenHeight === screenHeight && emojiPanelSize.screenWidth === screenWidth
      ? emojiPanelSize.height
      : fallbackEmojiHeight;
  const SAFE = useComposerBottomInset();
  const panelCapacity = Math.max(SAFE, attachmentSlotHeight, emojiHeight);
  const attachmentOpen = trayOpen && panelMode === 'attachments';
  const emojiOpen = trayOpen && panelMode === 'emoji';
  useEffect(() => {
    if (trayOpen && draftKey) markChatPanelCommit(draftKey);
  }, [draftKey, panelMode, trayOpen]);
  const activePanelHeight = panelMode === 'attachments' ? attachmentSlotHeight : emojiHeight;

  const hasText = value.trim().length > 0;
  // Always keep the custom-emoji entry reachable: an empty collection still
  // contains the fixed first-cell action used to create the user's first emoji.
  const canSend = !disabled && !sending && hasText;
  // Keep the complete composer geometry while local reachability resolves. The
  // actions stay visible but disabled, so the first real row never gains a Plus
  // or microphone after the route transition.
  const showAttach = !!onPickAttachment && attachmentSources.length > 0;
  const showVoice = !!onSendVoice;
  const canAttach = !disabled && showAttach;
  const canVoice = !disabled && showVoice;
  const showMic = showVoice && !hasText;
  const showSend = hasText;
  // On touch, swap the actions in place while suggestions resize the composer.
  const animateActionSwap = IS_ELECTRON && composerHasMounted.current;
  // Fade only the foreground glyph so the native glass surface stays fully visible.
  const animateActionGlyph = IS_MOBILE && showVoice;
  const actionGlyphEntering =
    animateActionGlyph && composerHasMounted.current ? COMPOSER_ACTION_GLYPH_ENTER : undefined;

  // Touch hides the suggestion strip the moment the field blurs (tapping the
  // message list, opening a panel, dismissing the keyboard). Electron ignores
  // focus: clicking a card cell blurs the field on web, and hiding then would
  // unmount the cell before its click lands.
  const [inputFocused, setInputFocused] = useState(false);
  const suggestionsVisible =
    !disabled &&
    !commandMenuVisible &&
    emojiSuggestions.length > 0 &&
    (IS_ELECTRON || inputFocused);

  // Auto-grow height — applied ONLY for multiple lines. A single line keeps the
  // input height-less (it hugs its content and the wrapper centres it), so the
  // text stays vertically centred; forcing any height ≥ the snug text leaves
  // slack that iOS top-anchors, nudging the line up. For multiple lines we must
  // force a height because intrinsic sizing is unreliable for *programmatic*
  // edits (iOS doesn't re-measure a setValue, and a trailing '\n' isn't counted
  // until a glyph lands on it) — so a long-press newline wouldn't grow the field.
  // Take the larger of the measured height (catches soft-wrapped lines) and the
  // '\n' count times the calibrated real line height (catches the uncounted
  // trailing newline, exactly — no slack). Clamp to INPUT_MAX_HEIGHT, then scroll.
  const lineCount = value.length === 0 ? 1 : value.split('\n').length;
  const multiLineHeight =
    lineCount > 1
      ? Math.min(Math.max(contentHeight, lineCount * lineUnit), INPUT_MAX_HEIGHT)
      : undefined;

  // Panel content feedback stays independent from the animated slot height.
  const attachmentProgress = useSharedValue(0);
  const glassPanel = useSharedValue<ComposerPanelMode | null>(null);
  const emojiProgress = useSharedValue(0);
  // Absolute custom-panel height. Each surface owns its target: attachments hug
  // their tile row, while emoji keeps its taller keyboard-like browsing area.
  // Start at the already-visible safe-area height so the first animation has no
  // invisible 0 → SAFE segment before the panel appears to move.
  const customPanelHeight = useSharedValue(SAFE);
  const panelTargetHeight = useSharedValue(SAFE);
  const keyboardTakeover = useSharedValue(0);
  const scheduledPanelTransitionRef = useRef(`closed:${SAFE}`);
  const animatePanelTransition = useCallback(
    (open: boolean, mode: ComposerPanelMode, targetHeight: number) => {
      scheduledPanelTransitionRef.current = open ? `${mode}:${targetHeight}` : `closed:${SAFE}`;
      scheduleOnUI(() => {
        'worklet';
        const endHeight = open ? targetHeight : SAFE;
        panelTargetHeight.value = endHeight;
        keyboardTakeover.value = 0;
        if (IS_IOS && open) glassPanel.value = mode;
        // Keep the current panel height when switching between panels.
        if (open && customPanelHeight.value <= SAFE && keyboardOccupiedHeight.value > SAFE) {
          customPanelHeight.value = keyboardOccupiedHeight.value;
        }
        const fade = { duration: 140, easing: COMPOSER_PANEL_EASE };
        attachmentProgress.value = withTiming(open && mode === 'attachments' ? 1 : 0, fade);
        emojiProgress.value = withTiming(open && mode === 'emoji' ? 1 : 0, fade);
        customPanelHeight.value = withTiming(
          endHeight,
          {
            duration: open ? 240 : 320,
            easing: COMPOSER_PANEL_EASE,
          },
          (finished) => {
            if (!finished) return;
            if (IS_IOS && !open) glassPanel.value = null;
            if (mode === 'emoji') scheduleOnRN(setEmojiMounted, open);
          },
        );
      });
    },
    [
      glassPanel,
      attachmentProgress,
      customPanelHeight,
      emojiProgress,
      keyboardOccupiedHeight,
      keyboardTakeover,
      panelTargetHeight,
      SAFE,
    ],
  );
  useEffect(() => {
    const key = trayOpen ? `${panelMode}:${activePanelHeight}` : `closed:${SAFE}`;
    // Button handlers schedule the UI-thread animation before React reconciles.
    // Other close paths (message-area tap, input focus) still reconcile here.
    if (scheduledPanelTransitionRef.current === key) return;
    animatePanelTransition(trayOpen, panelMode, activePanelHeight);
  }, [activePanelHeight, animatePanelTransition, panelMode, trayOpen, SAFE]);

  const transitionPanelToKeyboard = useCallback(() => {
    // Do not shrink the panel before the keyboard starts moving. Fade its body,
    // then interpolate the occupied height directly from the
    // current panel to the keyboard with no down-then-up dip.
    scheduledPanelTransitionRef.current = `closed:${SAFE}`;
    scheduleOnUI(() => {
      'worklet';
      if (overlayComposer) {
        cancelAnimation(customPanelHeight);
        panelTargetHeight.value = customPanelHeight.value;
      }
      keyboardTakeover.value = 1;
      if (IS_IOS) glassPanel.value = null;
      const fade = { duration: 140, easing: COMPOSER_PANEL_EASE };
      attachmentProgress.value = withTiming(0, fade);
      emojiProgress.value = withTiming(0, fade);
    });
  }, [
    glassPanel,
    attachmentProgress,
    customPanelHeight,
    emojiProgress,
    keyboardTakeover,
    panelTargetHeight,
    SAFE,
    overlayComposer,
  ]);

  useAnimatedReaction(
    () => keyboardProgress.value,
    (progress, previousProgress) => {
      if (keyboardTakeover.value === 1 && progress >= 1) {
        panelTargetHeight.value = SAFE;
        customPanelHeight.value = SAFE;
        keyboardTakeover.value = 0;
      } else if (keyboardTakeover.value === 1 && progress <= 0 && (previousProgress ?? 0) > 0) {
        panelTargetHeight.value = SAFE;
        customPanelHeight.value = withTiming(SAFE, {
          duration: 180,
          easing: COMPOSER_PANEL_EASE,
        });
        keyboardTakeover.value = 0;
      }
    },
  );

  const plusStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${attachmentProgress.value * 45}deg` }],
  }));
  // The slot is the tallest of the keyboard with clearance, the animated active panel, or the
  // home-indicator safe area. Keyboard and custom surfaces never stack.
  const occupiedHeight = useDerivedValue(() => {
    const kb = keyboardOccupiedHeight.value;
    const customHeight = customPanelHeight.value;
    const handingOff = keyboardTakeover.value === 1;
    return handingOff
      ? interpolateComposerPanelToKeyboard(customHeight, kb, keyboardProgress.value, SAFE)
      : Math.max(kb, customHeight, SAFE);
  });
  // Suggestions extend above the text row and count toward transient occlusion.
  const feedbackAdjustment = (suggestionsVisible ? SUGGESTION_STRIP_HEIGHT : 0) + commandMenuHeight;
  const composerFeedbackClearance = aboveInputHeight + feedbackAdjustment;
  const surfaceMotion = useAnimatedStyle(() =>
    overlayComposer
      ? { transform: [{ translateY: SAFE - occupiedHeight.value }] }
      : {
          marginTop: -(
            bottomBarHeight +
            SAFE +
            composerFeedbackClearance +
            (composerRowExtra?.value ?? 0)
          ),
        },
  );
  const inlinePanelStyle = useAnimatedStyle(() =>
    overlayComposer ? {} : { height: occupiedHeight.value - COMPOSER_PANEL_OFFSET },
  );
  // Only the custom panels own a sheet. The resting inset and native keyboard
  // stay clear, and switching panels keeps the shared sheet in place.
  const panelBackgroundStyle = useAnimatedStyle(() =>
    IS_IOS
      ? { display: glassPanel.value ? ('flex' as const) : ('none' as const) }
      : { opacity: Math.min(1, attachmentProgress.value + emojiProgress.value) },
  );
  useAnimatedReaction(
    () => {
      if (!overlayComposer || !composerInset) return null;
      if (showingVoiceRecorder) return { inset: 0, settled: true };
      return {
        inset: occupiedHeight.value - SAFE,
        settled: !keyboardMoving.value && customPanelHeight.value === panelTargetHeight.value,
      };
    },
    (surface, previous) => {
      if (!surface || !composerInset) return;
      if (surface.inset !== previous?.inset) composerInset.value = surface.inset;
      if (surface.settled && settledComposerInset) settledComposerInset.value = surface.inset;
    },
  );
  const attachmentStyle = useAnimatedStyle(() =>
    IS_IOS
      ? // Keep native glass at full opacity for the duration of the composer slide.
        { display: glassPanel.value === 'attachments' ? ('flex' as const) : ('none' as const) }
      : { opacity: attachmentProgress.value },
  );
  const emojiStyle = useAnimatedStyle(() => ({ opacity: emojiProgress.value }));

  // Stable across renders (a ref holds the latest parent callback) so the
  // memoized AttachmentPanel never re-renders on keystrokes or tray toggles.
  const pickRef = useRef(onPickAttachment);
  pickRef.current = onPickAttachment;
  const handlePick = useCallback(
    (source: AttachmentSource) => {
      setTrayOpen(false);
      setDesktopAttachmentAnchor(null);
      setDesktopEmojiVisible(false);
      pickRef.current?.(source);
    },
    [setTrayOpen],
  );

  function toggleTray() {
    if (IS_ELECTRON) {
      const request = ++desktopPanelRequest.current;
      setTrayOpen(false);
      setDesktopEmojiVisible(false);
      if (desktopAttachmentAnchor) {
        setDesktopAttachmentAnchor(null);
        return;
      }
      attachmentButtonRef.current?.measureInWindow((x, y) => {
        if (request !== desktopPanelRequest.current) return;
        setDesktopAttachmentAnchor({ x, y });
      });
      return;
    }
    if (attachmentOpen) {
      transitionPanelToKeyboard();
      setTrayOpen(false);
      inputRef.current?.focus(); // raise the keyboard back
    } else {
      if (draftKey) markChatPanelRequest(draftKey);
      // Start compositor work before the React state update so first-open
      // reconciliation cannot delay the visible response to the tap.
      animatePanelTransition(true, 'attachments', attachmentSlotHeight);
      setPanelMode('attachments');
      Keyboard.dismiss();
      setTrayOpen(true);
    }
  }

  function startRecording() {
    Keyboard.dismiss();
    setTrayOpen(false);
    setDesktopAttachmentAnchor(null);
    setDesktopEmojiVisible(false);
    setRecording(true);
  }

  function toggleEmojiPicker() {
    if (IS_ELECTRON) {
      const request = ++desktopPanelRequest.current;
      setTrayOpen(false);
      setDesktopAttachmentAnchor(null);
      if (desktopEmojiVisible) {
        setDesktopEmojiVisible(false);
        return;
      }
      emojiButtonRef.current?.measureInWindow((x, y, width, height) => {
        if (request !== desktopPanelRequest.current) return;
        setDesktopEmojiAnchor({ x, y, width, height });
        setDesktopEmojiMounted(true);
        setDesktopEmojiVisible(true);
      });
      return;
    }
    if (emojiOpen) {
      transitionPanelToKeyboard();
      setTrayOpen(false);
      inputRef.current?.focus();
      return;
    }
    if (draftKey) markChatPanelRequest(draftKey);
    const nextEmojiHeight = resolveComposerEmojiHeight(
      keyboardOccupiedHeight.get(),
      keyboardProgress.get(),
      SAFE,
      emojiHeight,
    );
    // The UI-thread transition starts immediately. If idle prewarming has not
    // finished, its completion mounts the heavy picker after the motion settles.
    setEmojiPanelSize({
      height: nextEmojiHeight,
      screenHeight,
      screenWidth,
    });
    animatePanelTransition(true, 'emoji', nextEmojiHeight);
    setPanelMode('emoji');
    Keyboard.dismiss();
    setTrayOpen(true);
  }

  const sendRef = useRef<typeof onSend | undefined>(onSend);
  sendRef.current = disabled ? undefined : onSend;
  const sendEmoji = useCallback((emoji: CustomEmoji) => {
    void sendRef.current?.(`:${emoji.shortcode}:`, [emoji]);
  }, []);

  const selectEmojiSuggestion = useCallback(
    (emoji: CustomEmoji) => {
      // A suggestion pick sends the emoji straight away through the
      // standalone send path and clears the draft, mirroring a sticker pick.
      // The filter input is cleared synchronously too — waiting for the
      // debounce would leave the card visible for one more beat.
      sendEmoji(emoji);
      setValue('');
      setSuggestionQuery('');
      setContentHeight(INPUT_LINE_HEIGHT);
      if (draftKey) clearDraft(draftKey);
      inputRef.current?.focus();
    },
    [clearDraft, draftKey, sendEmoji],
  );

  const insertUnicodeEmoji = useCallback(
    (emoji: string, restoreFocus: boolean) => {
      const currentValue = valueRef.current;
      const start = Math.min(selectionRef.current.start, currentValue.length);
      const end = Math.min(selectionRef.current.end, currentValue.length);
      const next = currentValue.slice(0, start) + emoji + currentValue.slice(end);
      const caret = start + emoji.length;
      valueRef.current = next;
      setValue(next);
      if (draftKey) setDraft(draftKey, next);
      setForcedSelection({ start: caret, end: caret });
      selectionRef.current = { start: caret, end: caret };
      if (restoreFocus) inputRef.current?.focus();
    },
    [draftKey, setDraft],
  );

  const selectInlineEmoji = useCallback(
    (emoji: string | CustomEmoji) => {
      if (typeof emoji === 'string') {
        insertUnicodeEmoji(emoji, false);
        return;
      }
      sendEmoji(emoji);
    },
    [insertUnicodeEmoji, sendEmoji],
  );

  function selectDesktopEmoji(emoji: string | CustomEmoji) {
    // Pick-and-done: a selection closes the desktop popover. A Unicode pick
    // then retakes composer focus so typing continues at the insertion caret.
    setDesktopEmojiVisible(false);
    if (typeof emoji !== 'string') {
      sendEmoji(emoji);
      return;
    }
    insertUnicodeEmoji(emoji, true);
  }

  // Native Enter-to-send uses `submitBehavior="submit"`, so return fires this
  // without inserting a newline. Electron is handled separately below because
  // React Native Web does not consume submitBehavior.
  function handleSubmitEditing() {
    // Desktop keydown owns sending; never double-submit after completion.
    if (IS_ELECTRON) return;
    if (completion.matches.length) {
      completion.select(completion.matches[completion.index]);
      return;
    }
    if (enterToSend) void handleSend();
  }

  function handleComposerKeyPress(event: NativeSyntheticEvent<TextInputKeyPressEventData>) {
    if (!IS_ELECTRON) return;
    const desktopEvent = event as DesktopTextInputKeyEvent;
    const nativeEvent = desktopEvent.nativeEvent;
    const key = desktopEvent.key ?? nativeEvent.key;
    const isComposing = !!(
      desktopEvent.isComposing ||
      nativeEvent.isComposing ||
      desktopEvent.keyCode === 229 ||
      nativeEvent.keyCode === 229
    );

    if (
      completion.keyDown({
        ...nativeEvent,
        ...desktopEvent,
        key,
        isComposing,
      })
    ) {
      event.preventDefault();
      return;
    }
    // With shortcode suggestions on screen, ArrowUp leaves the field and
    // enters the card (first match selected, caret hidden): ArrowLeft/Right
    // move within it, ArrowDown returns to the field with the caret at the
    // text end, and a plain Enter sends the selected match. All stay out of
    // the IME's way while a composition is in progress.
    if (!isComposing && suggestionsVisible) {
      const inCard = selectedSuggestionIndex !== null;

      if (key === 'ArrowUp') {
        // Swallow the key even in card mode: the field is one line, where the
        // default would move the (hidden) caret to the text start.
        event.preventDefault();
        if (!inCard) setSelectedSuggestionIndex(0);
        return;
      }
      if (key === 'ArrowDown' && inCard) {
        event.preventDefault();
        setSelectedSuggestionIndex(null);
        setForcedSelection({ start: value.length, end: value.length });
        return;
      }
      if (inCard && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        event.preventDefault();
        const delta = key === 'ArrowLeft' ? (isRTL ? 1 : -1) : isRTL ? -1 : 1;
        setSelectedSuggestionIndex(
          Math.min(Math.max(selectedSuggestionIndex + delta, 0), emojiSuggestions.length - 1),
        );
        return;
      }
      if (
        inCard &&
        key === 'Enter' &&
        !nativeEvent.shiftKey &&
        !nativeEvent.metaKey &&
        !nativeEvent.ctrlKey &&
        !nativeEvent.altKey
      ) {
        const emoji = emojiSuggestions[selectedSuggestionIndex];
        if (emoji) {
          event.preventDefault();
          selectEmojiSuggestion(emoji);
          return;
        }
      }
    }

    if (
      !shouldSendOnDesktopKeyPress({
        key,
        metaKey: desktopEvent.metaKey ?? nativeEvent.metaKey,
        ctrlKey: desktopEvent.ctrlKey ?? nativeEvent.ctrlKey,
        shiftKey: desktopEvent.shiftKey ?? nativeEvent.shiftKey,
        altKey: desktopEvent.altKey ?? nativeEvent.altKey,
        isComposing,
        repeat: desktopEvent.repeat ?? nativeEvent.repeat,
        platform: DESKTOP_OS,
        enterToSend,
      })
    ) {
      return;
    }
    event.preventDefault();
    void handleSend();
  }

  // On touch, long-press the send button (Enter-to-send only) to insert a line
  // break at the caret, then nudge the caret past it. Controlling `selection`
  // only for this one commit keeps normal typing uncontrolled.
  function insertNewline() {
    const start = Math.min(selectionRef.current.start, value.length);
    const end = Math.min(selectionRef.current.end, value.length);
    setValue(value.slice(0, start) + '\n' + value.slice(end));
    setForcedSelection({ start: start + 1, end: start + 1 });
    impact('light');
  }

  async function handleSend() {
    if (!canSend) return;
    await sendText(value);
  }

  async function sendText(rawText: string) {
    if (disabled || sendInFlight.current || !rawText.trim()) return;
    const text = normalizeBareNostrUris(rawText.trim());
    const usedCustomEmojis: CustomEmoji[] = [];
    const seenShortcodes = new Set<string>();
    const shortcodeRe = /:([A-Za-z0-9_-]{1,64}):/g;
    let match: RegExpExecArray | null;
    while ((match = shortcodeRe.exec(text)) !== null) {
      const key = match[1].toLowerCase();
      const emoji = customEmojiByShortcode.get(key);
      if (emoji && !seenShortcodes.has(key)) {
        seenShortcodes.add(key);
        usedCustomEmojis.push(emoji);
      }
    }
    sendInFlight.current = true;
    // Clear immediately — UI feels snappy. Restore on synchronous failure.
    // Clearing the value collapses the field back to one line (the empty-state
    // height clamp below); reset the measured height too so the next keystroke
    // doesn't briefly flash the prior multi-line height before it re-measures.
    setValue('');
    valueRef.current = '';
    setContentHeight(INPUT_LINE_HEIGHT);
    if (draftKey) clearDraft(draftKey);
    setSending(true);
    try {
      await onSend(text, usedCustomEmojis);
    } catch (error) {
      // A pre-send gate can fail before publish work is scheduled. Restore the
      // draft in that case; failures after optimistic storage remain bubble state.
      setValue(text);
      valueRef.current = text;
      if (draftKey) setDraft(draftKey, text);
      const failure = classifyMessageSendFailure(error);
      showToast(
        failure.kind === 'not_ready'
          ? t('composer.send_not_ready')
          : failure.kind === 'reason'
            ? failure.reason
            : t('composer.send_failed'),
        { variant: 'error', target: 'detail' },
      );
    } finally {
      sendInFlight.current = false;
      setSending(false);
    }
  }

  useElectronComposerTypingFocus({
    enabled: !checking && !recording,
    inputRef,
  });
  useElectronComposerFilePaste({
    enabled: !disabled && !recording,
    inputRef,
    onPasteFiles,
  });
  useElectronComposerEscape({
    active:
      !checking &&
      ((!!commandPeer && liveDataEnabled && !disabled && completion.dismissible) ||
        replyTo != null),
    onCancel:
      commandPeer && liveDataEnabled && !disabled && completion.dismissible
        ? completion.dismiss
        : onCancelReply,
  });

  const hiddenControlAccessibility = checking
    ? ({
        accessibilityElementsHidden: true,
        importantForAccessibility: 'no-hide-descendants',
        'aria-hidden': true,
        ...(IS_WEB ? { inert: true } : {}),
      } as const)
    : undefined;

  if (!checking && recording && onSendVoice) {
    return (
      <VoiceRecorderBar
        composerOcclusionExtra={composerOcclusionExtra}
        aboveInput={aboveInput}
        onSendVoice={(p) => {
          setRecording(false);
          onSendVoice(p);
        }}
        onCancel={() => setRecording(false)}
      />
    );
  }

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        overlayComposer
          ? [
              styles.overlayComposer,
              // Keep the complete panel inside its touchable parent. The part below
              // the screen is clipped by the window as the whole composer slides.
              { bottom: SAFE - panelCapacity },
            ]
          : undefined,
        surfaceMotion,
        { zIndex: 1 },
      ]}
    >
      <ChatComposerFeedbackSlot
        occlusion={composerOcclusionExtra}
        occlusionAdjustment={feedbackAdjustment}
        height={aboveInputHeight}
        onHeightChange={(height) => setAboveInputHeight((current) => Math.max(current, height))}
      >
        {aboveInput}
      </ChatComposerFeedbackSlot>
      {suggestionsVisible ? (
        // Shortcode suggestions: a floating `surfaceElevated` card above the
        // input control, hugging its content with its leading
        // edge flush to the input box's leading edge. Its strip height is
        // compensated in this container's negative top margin, so the
        // message list never reflows.
        <View
          pointerEvents="box-none"
          style={{
            height: SUGGESTION_STRIP_HEIGHT,
            justifyContent: 'flex-end',
            zIndex: 1,
            // The input box starts after the attach button and the row gap
            // when they're present; otherwise at the composer gutter.
            paddingStart: gutter + (showAttach ? COMPOSER_ACTION_SIZE + spacing.sm : 0),
          }}
        >
          <View
            style={{
              alignSelf: 'flex-start',
              flexDirection: 'row',
              gap: spacing.xs,
              padding: spacing.xs,
              // Keep the card close to the floating input controls.
              marginBottom: -spacing.xs,
              backgroundColor: c.surfaceElevated,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: c.border,
              borderRadius: radius.lg,
              ...surfaceShadow,
            }}
          >
            {emojiSuggestions.map((emoji, index) => (
              <Pressable
                key={`${emoji.shortcode}:${emoji.url}`}
                accessibilityRole="button"
                accessibilityLabel={emoji.shortcode}
                onPress={() => selectEmojiSuggestion(emoji)}
                style={({ pressed }) => ({
                  padding: spacing.xs,
                  borderRadius: radius.md,
                  backgroundColor:
                    pressed || index === selectedSuggestionIndex ? c.surfaceMuted : 'transparent',
                })}
              >
                <CustomEmojiImage
                  emoji={emoji}
                  size={emojiSize.composerSuggestionImage}
                  clickable={false}
                  cornerRadius={radius.xs}
                />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
      <View
        pointerEvents="box-none"
        style={{
          // Keep the resting composer compact. The row expands as text wraps.
          minHeight: bottomBarHeight,
          paddingHorizontal: gutter,
          paddingTop: uiDensity.composerPaddingTop,
          paddingBottom: uiDensity.composerPaddingBottom,
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: spacing.sm,
        }}
      >
        {/* The scrollbar clears the full field, but the fade stays behind the resting row. */}
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              top: uiDensity.composerPaddingTop,
              bottom: -SAFE,
              pointerEvents: 'none',
            },
          ]}
        >
          <ChromeBackdrop
            scrollbarOcclusion="bottom"
            floatingFadeHeight={bottomBarHeight + SAFE - uiDensity.composerPaddingTop}
          />
        </View>
        {showAttach ? (
          <View
            ref={attachmentButtonRef}
            collapsable={false}
            {...hiddenControlAccessibility}
            style={checking && styles.hiddenControl}
          >
            <FloatingIconButton
              size={COMPOSER_ACTION_SIZE}
              onPress={toggleTray}
              disabled={!canAttach}
              keepEnabledAppearance={groupMembershipPending}
              accessibilityLabel={t('message_detail.attachment')}
              icon={
                <Animated.View style={plusStyle}>
                  <Plus
                    strokeWidth={iconStrokeWidth.default}
                    size={COMPOSER_PLUS_ICON_SIZE}
                    color={c.text}
                  />
                </Animated.View>
              }
            />
          </View>
        ) : null}
        <View
          testID="composer-input-surface"
          // Keep the native text field attached when command suggestions toggle clipping.
          collapsable={false}
          {...hiddenControlAccessibility}
          style={[
            { flex: 1, borderRadius: COMPOSER_RADIUS },
            commandMenuVisible && { overflow: 'hidden' },
            checking && styles.hiddenControl,
          ]}
        >
          {usesOpaqueFloatingMaterial() ? (
            <FloatingMaterial cornerRadius={COMPOSER_RADIUS} />
          ) : (
            <GlassSurface
              color={c.surfaceElevated}
              borderColor={c.border}
              cornerRadius={COMPOSER_RADIUS}
            />
          )}
          {commandMenuVisible ? (
            <>
              <CommandSuggestions
                commands={completion.matches}
                selectedIndex={completion.index}
                onSelect={completion.select}
                onInsert={(command) => completion.select(command, true)}
                contentInset={INPUT_CONTENT_INSET}
                surfaceRadius={COMPOSER_RADIUS}
                actionSize={INPUT_ACTION_SIZE}
                actionIconSize={COMPOSER_ICON_SIZE}
                actionInset={INPUT_ACTION_INSET}
              />
              <View
                testID="command-suggestions-divider"
                style={{
                  height: StyleSheet.hairlineWidth,
                  marginHorizontal: INPUT_CONTENT_INSET,
                  backgroundColor: commandSeparatorColor,
                }}
              />
            </>
          ) : null}
          <Animated.View
            testID="composer-text-field"
            onLayout={(event) => {
              const height = event.nativeEvent.layout.height;
              composerRowExtra?.set(Math.max(0, height - COMPOSER_ACTION_SIZE));
            }}
            style={{
              position: 'relative',
              minHeight: COMPOSER_ACTION_SIZE,
              paddingTop: replyTo ? 0 : spacing.sm,
              paddingBottom: spacing.sm,
              justifyContent: 'center',
              gap: spacing.xs,
            }}
          >
            {replyTo ? (
              <QuotedReply
                bare
                senderName={replyTo.senderName}
                contentPreview={replyTo.contentPreview}
                onPress={onPressReply}
                onCancel={onCancelReply}
                cancelSize={INPUT_ACTION_SIZE}
                cancelIconSize={COMPOSER_ICON_SIZE}
                cancelInset={INPUT_ACTION_INSET}
                cancelAccessibilityLabel={t('comments.cancel_reply')}
                feedbackSurfaceRadius={COMPOSER_RADIUS}
                style={{
                  paddingVertical: spacing.sm + spacing.xs,
                  paddingStart: INPUT_CONTENT_INSET,
                }}
              />
            ) : null}
            <TextInput
              // Remount when the mode flips so iOS rebuilds the keyboard with the
              // new returnKeyType/submitBehavior. iOS won't refresh an already-
              // presented keyboard's return key in place; a fresh first-responder
              // cycle does. The flip only happens from the Settings screen (the
              // field isn't focused then), so remounting costs nothing — `value`
              // lives in the parent and survives.
              key={enterToSend ? 'enter-send' : 'enter-newline'}
              ref={inputRef}
              keyboardAppearance={IS_IOS ? colorScheme : undefined}
              value={value}
              editable={!checking}
              tabIndex={checking ? -1 : undefined}
              // While the suggestion card owns the arrow keys on Electron, the
              // field keeps focus but hides its caret.
              caretHidden={IS_ELECTRON && suggestionsVisible && selectedSuggestionIndex !== null}
              onChangeText={(text) => {
                valueRef.current = text;
                setValue(text);
                completion.changed();
                // Typed input leaves the suggestion card immediately; the
                // debounce timeout clears programmatic value changes as a
                // backstop.
                setSelectedSuggestionIndex(null);
                if (draftKey) setDraft(draftKey, text);
              }}
              onFocus={() => {
                if (draftKey) markChatInputFocus(draftKey);
                if (trayOpen) transitionPanelToKeyboard();
                setInputFocused(true);
                setTrayOpen(false);
                setDesktopAttachmentAnchor(null);
                setDesktopEmojiVisible(false);
              }}
              onBlur={() => setInputFocused(false)}
              onPressIn={() => {
                if (draftKey) markChatInputPress(draftKey);
              }}
              onContentSizeChange={(e) => {
                const h = e.nativeEvent.contentSize.height;
                setContentHeight(h);
                // Calibrate the real one-line height: the smallest non-empty
                // content height we ever see is exactly one line. Only lower it
                // (multi-line measurements are larger and must not raise it).
                if (value.length > 0 && h > 0 && h < lineUnit) setLineUnit(h);
              }}
              selection={forcedSelection}
              onSelectionChange={(e) => {
                selectionRef.current = e.nativeEvent.selection;
                // Release control the instant the forced caret lands, so the IME
                // owns the selection again for subsequent typing.
                if (forcedSelection) setForcedSelection(undefined);
              }}
              // Native: `submit` makes return fire onSubmitEditing and changes the
              // keyboard label to "Send". Electron handles plain/modified Enter in
              // onKeyPress because React Native Web does not consume submitBehavior;
              // Shift+Enter remains the browser-native newline.
              submitBehavior={enterToSend ? 'submit' : 'newline'}
              onSubmitEditing={handleSubmitEditing}
              onKeyPress={IS_ELECTRON ? handleComposerKeyPress : undefined}
              returnKeyType={enterToSend ? 'send' : 'default'}
              placeholder={t('chat.input_placeholder')}
              placeholderTextColor={c.textMuted}
              multiline
              style={{
                color: c.text,
                fontSize: typography.body.fontSize,
                fontFamily: typography.body.fontFamily,
                // Keep the web textarea in the same paint layer as its floating background.
                position: 'relative',
                // Chromium resolves `normal` to 21px for the 14px desktop font,
                // one pixel above our 20px empty-state cap. Use the registered
                // desktop body metric so content and viewport heights agree.
                lineHeight: IS_ELECTRON ? INPUT_LINE_HEIGHT : undefined,
                // Single line: no explicit height — the input hugs its content and
                // the wrapper's minHeight and justifyContent centre it, so
                // the line sits dead-centre (on native, don't add lineHeight or
                // minHeight: any forced size leaves slack that iOS top-anchors).
                // Multi-line:
                // `multiLineHeight` forces growth (intrinsic sizing is unreliable
                // for programmatic newline inserts — see above). The empty-state
                // maxHeight pins back to one line so a just-sent / fully-deleted
                // field snaps down (iOS keeps a grown height after a programmatic
                // clear otherwise).
                height: multiLineHeight,
                maxHeight: value.length === 0 ? INPUT_LINE_HEIGHT : INPUT_MAX_HEIGHT,
                paddingTop: 0,
                paddingBottom: 0,
                // Android TextInput supplies a native leading inset. Clear it so
                // the empty caret shares the quoted reply strip's logical edge.
                paddingStart: 0,
                // Shorten the input itself instead of padding its content, so its
                // scroll indicator ends before the emoji action on every platform.
                paddingEnd: 0,
                marginStart: INPUT_CONTENT_INSET,
                marginEnd: INPUT_ACTION_RESERVE,
                textAlignVertical: 'center',
              }}
            />
            <View
              ref={emojiButtonRef}
              collapsable={false}
              style={{
                position: 'absolute',
                end: INPUT_ACTION_INSET,
                bottom: INPUT_ACTION_BOTTOM,
              }}
            >
              <IconButton
                variant="plain"
                size={INPUT_ACTION_SIZE}
                onPress={toggleEmojiPicker}
                disabled={disabled}
                keepEnabledAppearance={groupMembershipPending}
                icon={
                  <Animated.View
                    key={emojiOpen ? 'keyboard' : 'emoji'}
                    entering={composerHasMounted.current ? FadeIn.duration(120) : undefined}
                  >
                    {emojiOpen ? (
                      <KeyboardIcon size={COMPOSER_ICON_SIZE} color={c.text} />
                    ) : (
                      <Smile size={COMPOSER_ICON_SIZE} color={c.text} />
                    )}
                  </Animated.View>
                }
                accessibilityLabel={
                  emojiOpen ? t('chat.emoji.show_keyboard') : t('chat.emoji.open_stickers')
                }
              />
            </View>
          </Animated.View>
        </View>
        {showVoice || showSend ? (
          <View
            {...hiddenControlAccessibility}
            style={[
              {
                width: COMPOSER_ACTION_SIZE,
                height: COMPOSER_ACTION_SIZE,
              },
              checking && styles.hiddenControl,
            ]}
          >
            {showMic ? (
              <Animated.View
                key="mic"
                entering={animateActionSwap ? FadeIn.duration(120) : undefined}
                exiting={IS_ELECTRON ? FadeOut.duration(120) : undefined}
                style={StyleSheet.absoluteFill}
              >
                <FloatingIconButton
                  size={COMPOSER_ACTION_SIZE}
                  onPress={startRecording}
                  disabled={!canVoice}
                  keepEnabledAppearance={groupMembershipPending}
                  accessibilityLabel={t('voice.start_recording')}
                  icon={
                    <Animated.View entering={actionGlyphEntering}>
                      <Mic size={COMPOSER_ICON_SIZE} color={c.text} />
                    </Animated.View>
                  }
                />
              </Animated.View>
            ) : showSend ? (
              // The shared outer action changes from mic to Send in place.
              <Animated.View
                key="send"
                entering={animateActionSwap ? ZoomIn.delay(70).duration(130) : undefined}
                exiting={IS_ELECTRON ? ZoomOut.duration(110) : undefined}
                style={StyleSheet.absoluteFill}
              >
                <ComposerSendButton
                  onPress={handleSend}
                  wrapIcon={
                    animateActionGlyph
                      ? (icon) => (
                          <Animated.View entering={actionGlyphEntering}>{icon}</Animated.View>
                        )
                      : undefined
                  }
                  // Touch users can long-press to insert a line break. Electron
                  // uses Shift+Enter and keeps this pointer-only action disabled.
                  onLongPress={!IS_ELECTRON && enterToSend ? insertNewline : undefined}
                  disabled={!canSend}
                  keepEnabledAppearance={groupMembershipPending && !sending}
                />
              </Animated.View>
            ) : null}
          </View>
        ) : null}
        {checking ? (
          <View style={styles.checking}>
            <FloatingMaterial cornerRadius={COMPOSER_RADIUS} />
            <ActivityIndicator size="small" color={c.textMuted} />
            <AppText variant="body" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {t('composer.checking')}
            </AppText>
          </View>
        ) : null}
      </View>
      <Animated.View
        pointerEvents="box-none"
        onLayout={({ nativeEvent: { layout } }) => {
          setPanelWidth((width) => (width === layout.width ? width : layout.width));
        }}
        style={[
          styles.panel,
          // Only a single-pane tray can extend below the system controls.
          rail,
          overlayComposer ? { height: panelCapacity - COMPOSER_PANEL_OFFSET } : inlinePanelStyle,
        ]}
      >
        {!IS_ELECTRON ? (
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, panelBackgroundStyle]}
          >
            <ComposerPanelMaterial />
          </Animated.View>
        ) : null}
        {showAttach ? (
          <Animated.View
            style={[
              {
                position: 'absolute',
                top: 0,
                start: 0,
                end: 0,
                height: attachmentHeight,
              },
              attachmentStyle,
              { pointerEvents: attachmentOpen ? 'auto' : 'none' },
            ]}
            importantForAccessibility={attachmentOpen ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={!attachmentOpen}
          >
            <AttachmentPanel width={panelWidth} sources={attachmentSources} onPick={handlePick} />
          </Animated.View>
        ) : null}
        {emojiMounted ? (
          <Animated.View
            style={[
              {
                position: 'absolute',
                top: 0,
                start: 0,
                end: 0,
                height: emojiHeight - COMPOSER_PANEL_OFFSET,
              },
              emojiStyle,
              { pointerEvents: emojiOpen ? 'auto' : 'none' },
            ]}
            importantForAccessibility={emojiOpen ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={!emojiOpen}
          >
            <Animated.View entering={FadeIn.duration(120)} style={{ flex: 1 }}>
              <ComposerEmojiPickerPanel
                active={emojiOpen}
                onSelect={selectInlineEmoji}
                customPacks={emojiCollection.packs}
                standaloneCustomEmojis={emojiCollection.standalone}
                safeBottom={insets.bottom}
                width={panelWidth}
              />
            </Animated.View>
          </Animated.View>
        ) : null}
      </Animated.View>
      {!checking && IS_ELECTRON && desktopAttachmentAnchor ? (
        <ComposerAttachmentMenu
          anchor={desktopAttachmentAnchor}
          sources={attachmentSources}
          onPick={handlePick}
          onClose={() => setDesktopAttachmentAnchor(null)}
        />
      ) : null}
      {!checking && IS_ELECTRON && desktopEmojiMounted ? (
        <Suspense fallback={null}>
          <LazyEmojiPickerSheet
            visible={desktopEmojiVisible}
            popoverAnchor={desktopEmojiAnchor ?? undefined}
            allowStandaloneEditing
            // The composer opens on the custom tab, matching the touch
            // composer's custom-only panel; the reaction picker keeps Unicode.
            initialMode="custom"
            customPacks={emojiCollection.packs}
            standaloneCustomEmojis={emojiCollection.standalone}
            onSelect={selectDesktopEmoji}
            onClose={() => setDesktopEmojiVisible(false)}
            onClosed={() => setDesktopEmojiMounted(false)}
          />
        </Suspense>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlayComposer: { position: 'absolute', start: 0, end: 0 },
  panel: {
    marginTop: COMPOSER_PANEL_OFFSET,
    overflow: 'hidden',
    ...composerPanelCorners,
  },
  hiddenControl: { opacity: 0, pointerEvents: 'none' },
  checking: {
    position: 'absolute',
    start: spacing.lg,
    end: spacing.lg,
    top: uiDensity.composerPaddingTop,
    bottom: uiDensity.composerPaddingBottom,
    paddingHorizontal: spacing.md,
    borderRadius: COMPOSER_RADIUS,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
});

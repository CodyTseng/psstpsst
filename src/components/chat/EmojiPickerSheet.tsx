import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { useOverlayPresentation } from '@/hooks/use-overlay-presentation';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSheetBottomInset } from '@/components/common/use-sheet-bottom-inset';

import { AppText } from '@/components/common/AppText';
import { BottomSheet } from '@/components/common/BottomSheet';
import { ChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { useAddCustomEmoji } from '@/hooks/use-add-custom-emoji';
import { useLanguageDirection } from '@/i18n/direction';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import type { CustomEmoji, EmojiPack } from '@/lib/nostr/custom-emoji';
import { IS_ANDROID, IS_ELECTRON, IS_IOS } from '@/lib/platform';
import {
  contentWidth,
  pointerActionMenuRadius,
  spacing,
  ThemeColorsContext,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';

import {
  emojiGridBottomInset,
  EmojiPickerModeSwitch,
  type PickerMode,
} from './emoji-picker-mode-switch';
import { useUnicodeEmojiGrid } from './unicode-emoji-grid';
import { scheduleComposerPanelWorkAfterPaint } from './composer-panel-scheduling';
import { EmojiPickerPanel } from './EmojiPickerPanel';
import { EmojiPickerSearchField } from './emoji-picker-search-field';
import { EmojiPickerTabs } from './emoji-picker-tabs';

export type EmojiPickerPopoverAnchor = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Fired after the picker has fully closed and its native Modal is gone. */
  onClosed?: () => void;
  onSelect: (emoji: string | CustomEmoji) => void;
  customPacks?: EmojiPack[];
  standaloneCustomEmojis?: CustomEmoji[];
  /** Restrict this invocation to Unicode reactions and omit the mode switch. */
  unicodeOnly?: boolean;
  /** The mode the picker opens (and resets) in. Default "unicode"; the composer
   * starts on "custom", matching its touch counterpart's custom-only panel. */
  initialMode?: PickerMode;
  /** Allow collection editing when this picker is owned by the composer. */
  allowStandaloneEditing?: boolean;
  /** Electron pointer anchor; when present, use a floating surface instead of a sheet. */
  popoverAnchor?: EmojiPickerPopoverAnchor;
};

const POPOVER_WIDTH = 400;
const POPOVER_HEIGHT = 400;
const POPOVER_MIN_HEIGHT = 240;
/** Full picker presented in a shared sheet or an anchored Electron popover. */
export function EmojiPickerSheet({
  visible,
  onClose,
  onClosed,
  onSelect,
  customPacks = [],
  standaloneCustomEmojis = [],
  unicodeOnly = false,
  initialMode = 'unicode',
  allowStandaloneEditing = false,
  popoverAnchor,
}: Props) {
  const c = useThemeColors();
  const surfaceShadow = useSurfaceShadow();
  const bottomInset = useSheetBottomInset();
  const [sheetWidth, setSheetWidth] = useState<number>();
  const { t } = useTranslation();
  const direction = useLanguageDirection();
  const { width: W, height: H } = useWindowDimensions();
  const addStandaloneEmoji = useAddCustomEmoji();
  const floating = IS_ELECTRON && popoverAnchor != null;
  const [overlayInset, setOverlayInset] = useState(0);
  // A floating iOS sheet can report zero even with the keyboard hidden.
  const modeSwitchBottomGap = floating
    ? spacing.sm
    : IS_IOS
      ? Math.max(spacing.lg, overlayInset)
      : bottomInset;
  const contentBottomInset = unicodeOnly
    ? (floating ? 0 : bottomInset) + spacing.md
    : emojiGridBottomInset(modeSwitchBottomGap);
  const [mode, setMode] = useState<PickerMode>(initialMode);
  const pickerMode: PickerMode = unicodeOnly ? 'unicode' : mode;
  const [query, setQuery] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const pendingCategoryRef = useRef<string | null>(null);

  const availableAbove = popoverAnchor ? popoverAnchor.y - spacing.sm * 2 : 0;
  const availableBelow = popoverAnchor
    ? H - (popoverAnchor.y + popoverAnchor.height) - spacing.sm * 2
    : 0;
  const placePopoverAbove = availableAbove >= availableBelow;
  const popoverAvailableHeight = placePopoverAbove ? availableAbove : availableBelow;
  const CARD_H = floating
    ? Math.min(
        POPOVER_HEIGHT,
        H - spacing.sm * 2,
        Math.max(POPOVER_MIN_HEIGHT, popoverAvailableHeight),
      )
    : Math.min(H * 0.52, 420);
  const cardWidth = floating
    ? Math.min(POPOVER_WIDTH, W - spacing.sm * 2)
    : isWideLayoutSize(W, H)
      ? Math.min(W, contentWidth.sheet)
      : W;
  const popoverLeft = popoverAnchor
    ? Math.max(
        spacing.sm,
        Math.min(popoverAnchor.x + popoverAnchor.width - cardWidth, W - spacing.sm - cardWidth),
      )
    : spacing.sm;
  const popoverTop = popoverAnchor
    ? placePopoverAbove
      ? Math.max(spacing.sm, popoverAnchor.y - spacing.sm - CARD_H)
      : Math.min(H - spacing.sm - CARD_H, popoverAnchor.y + popoverAnchor.height + spacing.sm)
    : spacing.sm;
  const afterCloseRef = useRef<(() => void) | null>(null);
  const onClosedRef = useRef(onClosed);
  const popoverWasVisible = useRef(false);
  useOverlayPresentation(floating && visible);
  useEffect(() => {
    onClosedRef.current = onClosed;
  }, [onClosed]);

  const [gridReady, setGridReady] = useState(false);
  const showGrid = useCallback(() => setGridReady(true), []);
  const finishClose = useCallback(() => {
    const afterClose = afterCloseRef.current;
    afterCloseRef.current = null;
    pendingCategoryRef.current = null;
    setGridReady(false);
    setMode(initialMode);
    setQuery('');
    setFilterQuery('');
    if (afterClose || onClosedRef.current) {
      // Wait for the Modal teardown to commit before navigating or opening
      // another native surface.
      setTimeout(() => {
        afterClose?.();
        onClosedRef.current?.();
      }, 0);
    }
  }, [initialMode]);

  useEffect(() => {
    if (!floating) return;
    if (visible) {
      popoverWasVisible.current = true;
      return scheduleComposerPanelWorkAfterPaint(showGrid);
    }
    if (popoverWasVisible.current) {
      popoverWasVisible.current = false;
      finishClose();
    }
  }, [visible, floating, finishClose, showGrid]);

  useEffect(() => {
    if (!query) return;
    const timeout = setTimeout(() => setFilterQuery(query), 200);
    return () => clearTimeout(timeout);
  }, [query]);

  const { tabs, jumpTo, listProps, listRef, surfaceColor, emptySearch } = useUnicodeEmojiGrid({
    width: floating ? cardWidth : (sheetWidth ?? cardWidth),
    bottomInset: contentBottomInset,
    onSelect,
    ready: gridReady && pickerMode === 'unicode',
    filterQuery,
  });

  useEffect(() => {
    const pending = pendingCategoryRef.current;
    if (pending && jumpTo(pending)) pendingCategoryRef.current = null;
  }, [jumpTo]);

  function selectCategory(slug: string) {
    pendingCategoryRef.current = jumpTo(slug) ? null : slug;
    setQuery('');
    setFilterQuery('');
  }

  const updateQuery = useCallback((value: string) => {
    if (value) pendingCategoryRef.current = null;
    setQuery(value);
    if (!value) setFilterQuery('');
  }, []);

  const selectMode = useCallback((nextMode: PickerMode) => {
    Keyboard.dismiss();
    setMode(nextMode);
  }, []);

  const closeThen = useCallback(
    (afterClose: () => void) => {
      afterCloseRef.current = afterClose;
      onClose();
    },
    [onClose],
  );

  const addCustomEmoji = useCallback(() => {
    closeThen(() => {
      void addStandaloneEmoji();
    });
  }, [addStandaloneEmoji, closeThen]);

  const openEmojiPacks = useCallback(() => {
    closeThen(() => {
      router.push('/emoji-packs');
    });
  }, [closeThen]);

  const openEmojiAuthor = useCallback(
    (authorPubkey: string) => {
      closeThen(() => {
        router.push({
          pathname: '/emoji-author/[pubkey]',
          params: { pubkey: authorPubkey },
        });
      });
    },
    [closeThen],
  );

  const pickerHeader =
    pickerMode === 'unicode' ? (
      <View style={{ direction, paddingTop: floating ? spacing.sm : undefined }}>
        <EmojiPickerSearchField value={query} onChangeText={updateQuery} />
        <EmojiPickerTabs {...tabs} onSelectCategory={selectCategory} />
      </View>
    ) : null;

  const statusStyle = {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: contentBottomInset,
  } as const;
  const fixedBody = !gridReady ? (
    <View style={statusStyle}>
      <ActivityIndicator color={c.textMuted} accessibilityState={{ busy: true }} />
    </View>
  ) : pickerMode === 'custom' ? (
    <Animated.View entering={FadeIn.duration(160)} style={{ flex: 1, direction }}>
      <EmojiPickerPanel
        active
        searchable
        allowStandaloneEditing={allowStandaloneEditing}
        backgroundColor={floating ? undefined : surfaceColor}
        onAddStandaloneEmoji={addCustomEmoji}
        onOpenEmojiAuthor={openEmojiAuthor}
        onOpenEmojiPacks={openEmojiPacks}
        onSelect={onSelect}
        customPacks={customPacks}
        standaloneCustomEmojis={standaloneCustomEmojis}
        safeBottom={contentBottomInset}
      />
    </Animated.View>
  ) : emptySearch ? (
    <View style={statusStyle}>
      <AppText variant="body" tone="muted">
        {t('chat.emoji.none')}
      </AppText>
    </View>
  ) : undefined;

  // The switch floats over scrolling emoji and needs an opaque track even
  // when the surrounding sheet uses translucent inset fills.
  const modeSwitch = !unicodeOnly ? (
    <ThemeColorsContext.Provider value={c}>
      <EmojiPickerModeSwitch mode={pickerMode} onChange={selectMode} bottom={modeSwitchBottomGap} />
    </ThemeColorsContext.Provider>
  ) : undefined;

  if (!floating) {
    return (
      <BottomSheet
        visible={visible}
        onClose={onClose}
        onOpened={showGrid}
        onClosed={finishClose}
        onSheetWidthChange={setSheetWidth}
        cardHeight={CARD_H + bottomInset}
        fixedSubheader={pickerHeader}
        fixedSubheaderStyle={{ paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 }}
        fixedBody={fixedBody}
        fixedBodyDragToDismiss={gridReady && pickerMode === 'unicode' && emptySearch}
        fixedBodyScrolls={gridReady && pickerMode === 'custom'}
        preserveAndroidListMomentum
        listProps={fixedBody ? undefined : listProps}
        listRef={listRef}
        // Use a fresh native list on Android when adding or removing sticky
        // headers while the keyboard changes the sheet's position.
        scrollResetKey={
          IS_ANDROID && pickerMode === 'unicode' && filterQuery.trim()
            ? 'unicode-search'
            : pickerMode
        }
        scrollStyle={{ flex: 1 }}
        scrollOverlay={modeSwitch}
        onScrollOverlayInsetChange={setOverlayInset}
      />
    );
  }

  if (!visible) return null;

  return (
    <ChromeBlurTarget.Provider value={undefined}>
      <Modal visible transparent statusBarTranslucent animationType="none" onRequestClose={onClose}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <Pressable hoverFeedback={false} style={StyleSheet.absoluteFill} onPress={onClose} />
          <View
            style={{
              position: 'absolute',
              top: popoverTop,
              left: popoverLeft,
              height: CARD_H,
              width: cardWidth,
              overflow: 'hidden',
              borderRadius: pointerActionMenuRadius,
              direction,
              ...surfaceShadow,
            }}
          >
            <FloatingMaterial cornerRadius={pointerActionMenuRadius} />
            {pickerHeader}
            {fixedBody ?? (
              <Animated.View entering={FadeIn.duration(160)} style={{ flex: 1 }}>
                <FlatList
                  ref={listRef}
                  {...listProps}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                />
              </Animated.View>
            )}
            {modeSwitch}
          </View>
        </GestureHandlerRootView>
      </Modal>
    </ChromeBlurTarget.Provider>
  );
}

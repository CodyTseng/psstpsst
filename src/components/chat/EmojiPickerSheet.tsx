import { router } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator,
  FlatList,
  type FlatListProps,
  type ListRenderItemInfo,
  Keyboard,
  Modal,
  Platform,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { useOverlayPresentation } from '@/hooks/use-overlay-presentation';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText } from '@/components/common/AppText';
import { BottomSheet } from '@/components/common/BottomSheet';
import { ChromeBlurTarget } from '@/components/common/ChromeBlurTarget';
import { FloatingMaterial } from '@/components/common/FloatingMaterial';
import { useFloatingMaterialBackdropColor } from '@/components/common/FloatingMaterialFallback';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { useAddCustomEmoji } from '@/hooks/use-add-custom-emoji';
import { useLanguageDirection } from '@/i18n/direction';
import { isWideLayoutSize } from '@/lib/layout/wide-layout';
import type { EmojiGroup, EmojiItem } from '@/lib/emoji/data';
import type { CustomEmoji, EmojiPack } from '@/lib/nostr/custom-emoji';
import { IS_ELECTRON } from '@/lib/platform';
import {
  contentWidth,
  emojiPickerLayout,
  emojiSize,
  pointerActionMenuRadius,
  radius,
  spacing,
  uiDensity,
  useSurfaceShadow,
  useThemeColors,
} from '@/theme';

import { scheduleComposerPanelWorkAfterPaint } from './composer-panel-scheduling';
import { EmojiPickerPanel } from './EmojiPickerPanel';
import { EmojiPickerSearchField } from './emoji-picker-search-field';
import { EmojiPickerTabs, UNICODE_EMOJI_CATEGORIES } from './emoji-picker-tabs';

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

const H_PAD = emojiPickerLayout.horizontalGutter;
const CELL = IS_ELECTRON ? 40 : 44;
const GRID_EMOJI_STYLE = IS_ELECTRON ? emojiSize.desktopGrid : emojiSize.grid;
const HEADER_H = 32;
const MODE_SWITCH_CONTENT_GAP = spacing.xl;
const POPOVER_WIDTH = 400;
const POPOVER_HEIGHT = 400;
const POPOVER_MIN_HEIGHT = 240;
const viewabilityConfig = { itemVisiblePercentThreshold: 0 };

type Row = { type: 'header'; slug: string } | { type: 'row'; slug: string; emojis: EmojiItem[] };

type PickerMode = 'unicode' | 'custom';

type PreparedEmojiRows = {
  items: Row[];
  headerIndexByGroup: Record<string, number>;
  stickyHeaderIndices: number[];
  layout: number[];
};

const EMPTY_PREPARED_EMOJI_ROWS: PreparedEmojiRows = {
  items: [],
  headerIndexByGroup: {},
  stickyHeaderIndices: [],
  layout: [],
};
const preparedEmojiRowsByColumns = new Map<number, PreparedEmojiRows>();

function readEmojiData(): typeof import('@/lib/emoji/data') {
  // Read bundled data only after opening the shell. A static import would
  // initialize the Unicode catalog with the picker chrome.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/lib/emoji/data');
}

function prepareEmojiRows(columns: number, groups: EmojiGroup[]): PreparedEmojiRows {
  const cached = preparedEmojiRowsByColumns.get(columns);
  if (cached) return cached;

  const items: Row[] = [];
  const headerIndexByGroup: Record<string, number> = {};
  const stickyHeaderIndices: number[] = [];
  const layout: number[] = [];
  let offset = 0;
  for (const group of groups) {
    headerIndexByGroup[group.slug] = items.length;
    stickyHeaderIndices.push(items.length);
    layout.push(offset);
    items.push({ type: 'header', slug: group.slug });
    offset += HEADER_H;
    for (const emojis of chunk(group.emojis, columns)) {
      layout.push(offset);
      items.push({ type: 'row', slug: group.slug, emojis });
      offset += CELL;
    }
  }

  const prepared = { items, headerIndexByGroup, stickyHeaderIndices, layout };
  preparedEmojiRowsByColumns.set(columns, prepared);
  return prepared;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const ignorePackSelection = () => {};

/** A single grid row of emoji buttons. Memoized — rows never change once built,
 * so scrolling re-renders nothing. */
const EmojiRow = memo(function EmojiRow({
  emojis,
  columns,
  onPick,
  color,
  interactionOverlay,
  direction,
}: {
  emojis: EmojiItem[];
  columns: number;
  onPick: (emoji: string) => void;
  color: string;
  interactionOverlay: string;
  direction: 'ltr' | 'rtl';
}) {
  return (
    <View
      style={{
        direction,
        flexDirection: 'row',
        justifyContent: 'space-between',
        height: CELL,
        paddingHorizontal: H_PAD,
      }}
    >
      {Array.from({ length: columns }, (_, index) => {
        const e = emojis[index];
        if (!e) return <View key={`empty-${index}`} style={{ width: CELL }} />;
        return (
          <Pressable
            key={e.slug}
            onPress={() => onPick(e.emoji)}
            style={({ pressed }) => ({
              width: CELL,
              height: CELL,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.md,
              backgroundColor: pressed ? interactionOverlay : 'transparent',
            })}
          >
            {/* A grid can mount dozens of glyphs in one scroll frame. Plain Text
                avoids one theme-store subscription per emoji while preserving
                the named emoji typography and resolved theme colour. */}
            <Text style={[GRID_EMOJI_STYLE, { color }]}>{e.emoji}</Text>
          </Pressable>
        );
      })}
    </View>
  );
});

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
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();
  const direction = useLanguageDirection();
  const { width: W, height: H } = useWindowDimensions();
  const addStandaloneEmoji = useAddCustomEmoji();
  const floating = IS_ELECTRON && popoverAnchor != null;
  const modeSwitchBottomGap = floating ? spacing.sm : 0;
  const contentBottomInset = unicodeOnly
    ? (floating ? 0 : insets.bottom) + spacing.md
    : (floating ? 0 : insets.bottom) +
      uiDensity.segmentedControlHeight +
      MODE_SWITCH_CONTENT_GAP +
      modeSwitchBottomGap;
  const [mode, setMode] = useState<PickerMode>(initialMode);
  const pickerMode: PickerMode = unicodeOnly ? 'unicode' : mode;
  const [query, setQuery] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [activeSlug, setActiveSlug] = useState(UNICODE_EMOJI_CATEGORIES[0].slug);
  const listRef = useRef<FlatList<Row>>(null);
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
  const columns = Math.max(6, Math.floor((cardWidth - H_PAD * 2) / CELL));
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

  // Flatten groups into [header, ...rows] items; remember each header's index
  // (for tab jumps) and the sticky-header indices. Gated on `gridReady` so the
  // ~1900-emoji build never runs on the first mount render or during the slide.
  // Prepared rows and offsets are retained by column count across picker opens.
  const unicodeData = gridReady && pickerMode === 'unicode' ? readEmojiData() : null;
  const preparedRows = useMemo(() => {
    if (!unicodeData) return EMPTY_PREPARED_EMOJI_ROWS;
    return prepareEmojiRows(columns, unicodeData.EMOJI_GROUPS);
  }, [columns, unicodeData]);
  const { items, headerIndexByGroup, stickyHeaderIndices } = preparedRows;

  const searchItems = useMemo<Row[] | null>(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q || !unicodeData) return null;
    const matched = unicodeData.ALL_EMOJI.filter((e) => e.name.includes(q) || e.slug.includes(q));
    return chunk(matched, columns).map(
      (emojis) => ({ type: 'row', slug: 'search', emojis }) as Row,
    );
  }, [columns, filterQuery, unicodeData]);

  const data = searchItems ?? items;

  // Fixed heights → exact getItemLayout (header rows are shorter than emoji rows).
  const layout = useMemo(() => {
    if (!searchItems) return preparedRows.layout;
    const offsets: number[] = [];
    let off = 0;
    for (const it of data) {
      offsets.push(off);
      off += it.type === 'header' ? HEADER_H : CELL;
    }
    return offsets;
  }, [data, preparedRows.layout, searchItems]);

  // Keep the callback stable for the lifetime of the list.
  const onViewable = useRef(({ viewableItems }: { viewableItems: { item: Row }[] }) => {
    const top = viewableItems[0]?.item;
    if (top && top.slug !== 'search') setActiveSlug(top.slug);
  }).current;

  useEffect(() => {
    const pending = pendingCategoryRef.current;
    if (!pending || filterQuery) return;
    const index = headerIndexByGroup[pending];
    if (index == null) return;
    pendingCategoryRef.current = null;
    listRef.current?.scrollToIndex({ index, animated: false });
  }, [headerIndexByGroup, filterQuery]);

  function jumpTo(slug: string) {
    setActiveSlug(slug);
    const index = headerIndexByGroup[slug];
    if (query || filterQuery || index == null) {
      pendingCategoryRef.current = slug;
      setQuery('');
      setFilterQuery('');
      return;
    }
    listRef.current?.scrollToIndex({ index, animated: false });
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

  const materialColor = useFloatingMaterialBackdropColor();
  const surfaceColor = floating ? materialColor : c.sheetBackground;
  const pickerHeader =
    pickerMode === 'unicode' ? (
      <View style={{ direction, paddingTop: floating ? spacing.sm : undefined }}>
        <EmojiPickerSearchField value={query} onChangeText={updateQuery} />
        <EmojiPickerTabs
          activePack={null}
          activeCategory={activeSlug}
          customPacks={[]}
          standaloneCustomEmojis={[]}
          onSelectPack={ignorePackSelection}
          onSelectCategory={jumpTo}
          unicodeGroups={UNICODE_EMOJI_CATEGORIES}
        />
      </View>
    ) : null;

  const listProps: FlatListProps<Row> = {
    data,
    extraData: direction,
    style: { flex: 1, direction },
    keyExtractor: (item, index) =>
      item.type === 'header' ? `h:${item.slug}` : `r:${item.slug}:${index}`,
    renderItem: ({ item }: ListRenderItemInfo<Row>) =>
      item.type === 'header' ? (
        <View
          style={{
            height: HEADER_H,
            justifyContent: 'center',
            paddingHorizontal: H_PAD,
            paddingVertical: spacing.xs,
            backgroundColor: surfaceColor,
          }}
        >
          <AppText variant="caption" weight="semibold" tone="muted">
            {t(`chat.emoji.categories.${item.slug}`)}
          </AppText>
        </View>
      ) : (
        <EmojiRow
          emojis={item.emojis}
          columns={columns}
          onPick={onSelect}
          color={c.text}
          interactionOverlay={c.interactionOverlay}
          direction={direction}
        />
      ),
    getItemLayout: (_, index) => ({
      length: data[index]?.type === 'header' ? HEADER_H : CELL,
      offset: layout[index] ?? 0,
      index,
    }),
    stickyHeaderIndices: searchItems ? undefined : stickyHeaderIndices,
    onViewableItemsChanged: onViewable,
    viewabilityConfig,
    onScrollToIndexFailed: () => {},
    keyboardShouldPersistTaps: 'handled',
    contentContainerStyle: { paddingBottom: contentBottomInset },
    // Avoid detaching clipped native children while the Android sheet moves.
    removeClippedSubviews: Platform.OS !== 'android',
    initialNumToRender: 6,
    maxToRenderPerBatch: 6,
    updateCellsBatchingPeriod: 40,
    windowSize: 7,
  };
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
  ) : searchItems?.length === 0 ? (
    <View style={statusStyle}>
      <AppText variant="body" tone="muted">
        {t('chat.emoji.none')}
      </AppText>
    </View>
  ) : undefined;

  const modeSwitch = !unicodeOnly ? (
    <SegmentedControl
      compact
      overContent
      value={pickerMode}
      options={[
        { value: 'unicode', label: t('chat.emoji.unicode') },
        { value: 'custom', label: t('chat.emoji.custom') },
      ]}
      onChange={selectMode}
      style={{
        position: 'absolute',
        bottom: floating ? modeSwitchBottomGap : insets.bottom,
        direction,
        ...surfaceShadow,
      }}
    />
  ) : undefined;

  if (!floating) {
    return (
      <BottomSheet
        visible={visible}
        onClose={onClose}
        onOpened={showGrid}
        onClosed={finishClose}
        cardHeight={CARD_H + insets.bottom}
        fixedSubheader={pickerHeader}
        fixedSubheaderStyle={{ paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 }}
        fixedBody={fixedBody}
        fixedBodyDragToDismiss={gridReady && pickerMode === 'unicode' && searchItems?.length === 0}
        fixedBodyScrolls={gridReady && pickerMode === 'custom'}
        preserveAndroidListMomentum
        listProps={fixedBody ? undefined : listProps}
        listRef={listRef}
        // Use a fresh native list on Android when adding or removing sticky
        // headers while the keyboard changes the sheet's position.
        scrollResetKey={Platform.OS === 'android' && searchItems ? 'unicode-search' : pickerMode}
        scrollStyle={{ flex: 1 }}
        scrollOverlay={modeSwitch}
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

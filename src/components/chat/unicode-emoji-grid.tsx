import { memo, useCallback, useMemo, useRef, useState } from 'react';
import {
  Text,
  View,
  type FlatList,
  type FlatListProps,
  type ListRenderItemInfo,
} from 'react-native';
import { useTranslation } from 'react-i18next';

import { AppText } from '@/components/common/AppText';
import { useFloatingMaterialBackdropColor } from '@/theme/floating-material';
import { InteractivePressable as Pressable } from '@/components/common/InteractivePressable';
import { useLanguageDirection } from '@/i18n/direction';
import type { EmojiGroup, EmojiItem } from '@/lib/emoji/data';
import { IS_ANDROID, IS_ELECTRON, IS_IOS } from '@/lib/platform';
import { emojiPickerLayout, emojiSize, radius, spacing, useThemeColors } from '@/theme';

import { UNICODE_EMOJI_CATEGORIES } from './emoji-picker-tabs';

const H_PAD = emojiPickerLayout.horizontalGutter;
const CELL = IS_ELECTRON ? 40 : 44;
const GRID_EMOJI_STYLE = IS_ELECTRON ? emojiSize.desktopGrid : emojiSize.grid;
const HEADER_H = 32;
const viewabilityConfig = { itemVisiblePercentThreshold: 0 };

export type UnicodeEmojiRow =
  { type: 'header'; slug: string } | { type: 'row'; slug: string; emojis: EmojiItem[] };

type PreparedEmojiRows = {
  items: UnicodeEmojiRow[];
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

  const items: UnicodeEmojiRow[] = [];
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
            accessibilityRole="button"
            accessibilityLabel={e.emoji}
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

type GridOptions = {
  width: number;
  bottomInset: number;
  onSelect: (emoji: string) => void;
  ready?: boolean;
  filterQuery?: string;
};

/** Shared by the keyboard tray and the full picker. The caller owns the scroll view. */
export function useUnicodeEmojiGrid({
  width,
  bottomInset,
  onSelect,
  ready = true,
  filterQuery = '',
}: GridOptions) {
  const listRef = useRef<FlatList<UnicodeEmojiRow>>(null);
  const [activeCategory, setActiveCategory] = useState(UNICODE_EMOJI_CATEGORIES[0].slug);
  const { t } = useTranslation();
  const c = useThemeColors();
  const direction = useLanguageDirection();
  const columns = Math.max(1, Math.floor((width - H_PAD * 2) / CELL));
  const unicodeData = ready ? readEmojiData() : null;
  const preparedRows = useMemo(() => {
    if (!unicodeData) return EMPTY_PREPARED_EMOJI_ROWS;
    return prepareEmojiRows(columns, unicodeData.EMOJI_GROUPS);
  }, [columns, unicodeData]);
  const { items, headerIndexByGroup, stickyHeaderIndices } = preparedRows;

  const searchItems = useMemo<UnicodeEmojiRow[] | null>(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q || !unicodeData) return null;
    const matched = unicodeData.ALL_EMOJI.filter((e) => e.name.includes(q) || e.slug.includes(q));
    return chunk(matched, columns).map(
      (emojis) => ({ type: 'row', slug: 'search', emojis }) as UnicodeEmojiRow,
    );
  }, [columns, filterQuery, unicodeData]);

  const data = searchItems ?? items;
  // A sheet can receive a tab tap before its grid mounts or while filtering.
  const jumpTo = useCallback(
    (slug: string) => {
      setActiveCategory(slug);
      const index = headerIndexByGroup[slug];
      if (index == null || searchItems || !listRef.current) return false;
      listRef.current.scrollToIndex({ index, animated: false });
      return true;
    },
    [headerIndexByGroup, searchItems],
  );

  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { item: UnicodeEmojiRow }[] }) => {
      const top = viewableItems[0]?.item;
      if (top && top.slug !== 'search') setActiveCategory(top.slug);
    },
    [],
  );
  const materialColor = useFloatingMaterialBackdropColor();
  // Glass shows through inline headings. Pinning them would put text over
  // scrolling emoji unless each heading painted its own opaque strip.
  const inlineHeadings = IS_IOS;
  const surfaceColor = inlineHeadings ? undefined : materialColor;
  const listProps: FlatListProps<UnicodeEmojiRow> = {
    data,
    extraData: direction,
    style: { flex: 1, direction },
    keyExtractor: (item, index) =>
      item.type === 'header' ? `h:${item.slug}` : `r:${item.slug}:${index}`,
    renderItem: ({ item }: ListRenderItemInfo<UnicodeEmojiRow>) =>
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
      offset: searchItems ? index * CELL : (preparedRows.layout[index] ?? 0),
      index,
    }),
    stickyHeaderIndices: searchItems || inlineHeadings ? undefined : stickyHeaderIndices,
    onViewableItemsChanged: onViewable,
    viewabilityConfig,
    onScrollToIndexFailed: () => {},
    keyboardShouldPersistTaps: 'handled',
    contentContainerStyle: { paddingBottom: bottomInset },
    // Avoid detaching clipped native children while the Android sheet moves.
    removeClippedSubviews: !IS_ANDROID,
    initialNumToRender: 6,
    maxToRenderPerBatch: 6,
    updateCellsBatchingPeriod: 40,
    windowSize: 7,
  };

  const tabs = {
    activePack: null,
    activeCategory,
    showSeparator: !inlineHeadings,
    customPacks: [],
    standaloneCustomEmojis: [],
    onSelectPack: ignorePackSelection,
    unicodeGroups: UNICODE_EMOJI_CATEGORIES,
  };
  return {
    tabs,
    jumpTo,
    listProps,
    listRef,
    surfaceColor,
    emptySearch: searchItems?.length === 0,
  };
}

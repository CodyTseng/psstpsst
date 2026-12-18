import { useDateTimePreferences } from '@/stores/date-time.store';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { PageScrollView } from '@/components/common/PageScrollView';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SectionLabel } from '@/components/common/SectionLabel';
import { MediaThumbnail } from '@/components/media/MediaThumbnail';
import {
  mediaGridCellSize,
  mediaGridColumnCount,
  mediaGridMonthAtTop,
  mediaGridOffsets,
} from '@/components/media/media-grid-layout';
import { InvalidRouteRedirect } from '@/components/navigation/InvalidRouteRedirect';
import { useIsContact } from '@/hooks/use-contacts';
import { useConversation } from '@/hooks/use-conversations';
import { type ConversationMediaItem, useConversationMedia } from '@/hooks/use-conversation-media';
import {
  optionalRouteTextParam,
  routeConversationKeyParam,
  routeHexIdParam,
} from '@/lib/navigation/route-params';
import { formatMonthLabel, monthKey } from '@/lib/time';
import { useActiveAccount } from '@/stores/active-account.store';
import { mediaGrid, spacing, uiDensity } from '@/theme';

const GAP = spacing.xs;
const MONTH_HEADER_STYLE = {
  paddingHorizontal: spacing.lg,
  paddingVertical: spacing.sm,
};

function MonthLabel({ label }: { label: string }) {
  return (
    <SectionLabel weight="semibold" numberOfLines={1}>
      {label}
    </SectionLabel>
  );
}

/** A month divider, or a responsive grid row. `monthLabel` rides on both
 * so the floating header can read it off the topmost visible item. */
type MonthItem = { type: 'month'; key: string; monthLabel: string };
type RowItem = { type: 'row'; key: string; monthLabel: string; items: ConversationMediaItem[] };
type AlbumItem = MonthItem | RowItem;

/**
 * Conversation media gallery — an album of every image/video in the thread,
 * grouped by month. Built like the chat: an **inverted** `FlatList` (newest at
 * the bottom, opens there, scroll up for older) over a **windowed** query
 * (`useConversationMedia`) so it never loads the whole history. Opened fresh from
 * the profile it tails the newest; opened from an image deep in history (the
 * pager's grid button passes `?focus`/`focusOrderAt`) it anchors there and pages both
 * ways. A floating month label pins the current month to the top.
 */
export default function ConversationMediaGallery() {
  const { t } = useTranslation();
  const dateTimeFormatPreferences = useDateTimePreferences();
  const params = useLocalSearchParams<{
    key: string | string[];
    focus?: string | string[];
    focusOrderAt?: string | string[];
    focusAt?: string | string[];
    focusUrl?: string | string[];
  }>();
  const parsedConversationKey = routeConversationKeyParam(params.key);
  const conversationKey = parsedConversationKey ?? '';
  const focus = params.focus === undefined ? undefined : routeHexIdParam(params.focus);
  const focusOrderAt = optionalRouteTextParam(params.focusOrderAt, 32);
  const focusAt = optionalRouteTextParam(params.focusAt, 32);
  const focusUrl = optionalRouteTextParam(params.focusUrl, 2_048);
  const invalidRoute =
    !parsedConversationKey ||
    focus === null ||
    focusOrderAt === null ||
    focusAt === null ||
    focusUrl === null;
  const accountPubkey = useActiveAccount((s) => s.activePubkey);
  const isContact = useIsContact(accountPubkey ?? '', conversationKey);
  const { conversation } = useConversation(accountPubkey ?? '', conversationKey);
  const autoLoadRemote = conversation?.groupId
    ? conversation.hasReplied
    : isContact === true || conversationKey === accountPubkey;
  const [galleryWidth, setGalleryWidth] = useState(0);
  const [monthHeight, setMonthHeight] = useState(0);
  const titleClearance = useScreenHeaderClearance();

  const anchor = useMemo(() => {
    const orderAt = focusOrderAt
      ? Number(focusOrderAt)
      : focusAt
        ? Number(focusAt) * 1000
        : undefined;
    return focus && focusUrl && orderAt && Number.isSafeInteger(orderAt) && orderAt > 0
      ? { orderAt, messageId: focus, url: focusUrl }
      : null;
  }, [focus, focusAt, focusOrderAt, focusUrl]);

  const { items, loadOlder, loadNewer, hasMore, hasMoreNewer, anchored, loaded } =
    useConversationMedia(accountPubkey ?? '', conversationKey, anchor);

  const columns = mediaGridColumnCount(
    galleryWidth,
    mediaGrid.minColumns,
    uiDensity.mediaGridMinCellSize,
    GAP,
  );
  const cellSize = mediaGridCellSize(galleryWidth, columns, GAP);
  const rowHeight = cellSize + GAP; // cell + its marginBottom

  // Group the ascending items into month sections, each chunked into grid rows,
  // then reverse so the newest is data[0] (the bottom of the inverted list).
  const data = useMemo<AlbumItem[]>(() => {
    const asc: AlbumItem[] = [];
    let curMonth = '';
    let label = '';
    let buf: ConversationMediaItem[] = [];
    const flushRow = () => {
      if (buf.length) {
        asc.push({ type: 'row', key: `r:${buf[0].mediaKey}`, monthLabel: label, items: buf });
        buf = [];
      }
    };
    for (const item of items) {
      const m = monthKey(item.createdAt);
      if (m !== curMonth) {
        flushRow();
        curMonth = m;
        label = formatMonthLabel(item.createdAt, dateTimeFormatPreferences);
        asc.push({ type: 'month', key: `m:${m}`, monthLabel: label });
      }
      buf.push(item);
      if (buf.length === columns) flushRow();
    }
    flushRow();
    return asc.reverse();
  }, [columns, items, dateTimeFormatPreferences]);

  // Precomputed offsets so `getItemLayout` is O(1) — lets `scrollToIndex` (the
  // anchor jump) land exactly without measuring rows first.
  const offsets = useMemo(
    () => mediaGridOffsets(data, rowHeight, monthHeight),
    [data, rowHeight, monthHeight],
  );

  const getItemLayout = useCallback(
    (_data: ArrayLike<AlbumItem> | null | undefined, index: number) => ({
      length: offsets[index + 1] - offsets[index],
      offset: offsets[index],
      index,
    }),
    [offsets],
  );

  const listRef = useRef<FlatList<AlbumItem>>(null);

  // Anchored open: jump to the focused item's row once it's in the window.
  const didAnchorScroll = useRef(false);
  useEffect(() => {
    if (
      didAnchorScroll.current ||
      galleryWidth === 0 ||
      monthHeight === 0 ||
      !anchored ||
      !params.focus ||
      data.length === 0
    )
      return;
    const idx = data.findIndex(
      (it) =>
        it.type === 'row' &&
        it.items.some(
          (media) => media.messageId === params.focus && media.meta.url === params.focusUrl,
        ),
    );
    if (idx < 0) return;
    didAnchorScroll.current = true;
    requestAnimationFrame(() =>
      listRef.current?.scrollToIndex({ index: idx, viewPosition: 0.5, animated: false }),
    );
  }, [anchored, params.focus, params.focusUrl, data, galleryWidth, monthHeight]);

  // Inverted offsets start at the newest row. Ignore cells behind the title.
  const scrollY = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [month, setMonth] = useState<string | null>(null);
  const updateMonth = useCallback(
    (y: number) => {
      setMonth(mediaGridMonthAtTop(data, offsets, y + viewportHeight - titleClearance));
    },
    [data, offsets, viewportHeight, titleClearance],
  );
  useEffect(() => {
    updateMonth(scrollY.current);
  }, [updateMonth]);

  if (invalidRoute) return <InvalidRouteRedirect />;

  return (
    <AppScreen
      edges={[]}
      floatingHeader={
        <ScreenHeader
          title={t('media.title')}
          titleControl={
            month ? (
              <View style={{ pointerEvents: 'none' }}>
                <AppText variant="subtitle" weight="semibold" align="center" numberOfLines={1}>
                  {t('media.title')}
                </AppText>
                <AppText variant="caption" tone="muted" align="center" numberOfLines={1}>
                  {month}
                </AppText>
              </View>
            ) : undefined
          }
        />
      }
    >
      {!loaded ? null : data.length === 0 ? (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: spacing.xl,
            paddingTop: titleClearance + spacing.xl,
          }}
        >
          <AppText variant="body" tone="muted">
            {t('media.empty')}
          </AppText>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Measure the actual scaled label before the first anchored scroll. */}
          <View
            aria-hidden
            style={{
              ...MONTH_HEADER_STYLE,
              position: 'absolute',
              left: 0,
              right: 0,
              opacity: 0,
              pointerEvents: 'none',
            }}
            onLayout={({ nativeEvent: { layout } }) => {
              setGalleryWidth(layout.width);
              setMonthHeight(layout.height);
            }}
          >
            <MonthLabel label={data[0].monthLabel} />
          </View>
          {galleryWidth > 0 && monthHeight > 0 ? (
            <FlatList
              renderScrollComponent={(props) => (
                <PageScrollView
                  {...props}
                  timeline={{
                    top: titleClearance,
                    bottom: 0,
                  }}
                />
              )}
              onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
              ref={listRef}
              data={data}
              inverted
              keyExtractor={(item) => item.key}
              getItemLayout={getItemLayout}
              onScrollToIndexFailed={() => {}}
              // Inverted lists pin content to the bottom; when it doesn't fill the
              // viewport this top-aligns it instead (flex-end is the visual top once
              // flipped) so a sparse album reads top-down like a photos grid, not
              // stuck at the bottom. No effect once content overflows (then it
              // scrolls, opening at the newest).
              contentContainerStyle={{
                flexGrow: 1,
                justifyContent: 'flex-end',
                paddingBottom: titleClearance,
              }}
              onEndReached={() => {
                if (hasMore) loadOlder();
              }}
              onEndReachedThreshold={2}
              onScroll={(e) => {
                scrollY.current = e.nativeEvent.contentOffset.y;
                updateMonth(scrollY.current);
                // Inverted: y == 0 is the bottom (newest). Scrolling down to it in
                // anchored mode pages toward the live tail.
                if (anchored && hasMoreNewer && e.nativeEvent.contentOffset.y < spacing.xl)
                  loadNewer();
              }}
              scrollEventThrottle={16}
              renderItem={({ item }) =>
                item.type === 'month' ? (
                  <View style={MONTH_HEADER_STYLE}>
                    <MonthLabel label={item.monthLabel} />
                  </View>
                ) : (
                  <View style={{ flexDirection: 'row', gap: GAP, marginBottom: GAP }}>
                    {item.items.map((media) => (
                      <MediaThumbnail
                        autoLoad={autoLoadRemote}
                        key={media.mediaKey}
                        item={media}
                        size={cellSize}
                        conversationKey={conversationKey}
                      />
                    ))}
                  </View>
                )
              }
            />
          ) : null}
        </View>
      )}
    </AppScreen>
  );
}

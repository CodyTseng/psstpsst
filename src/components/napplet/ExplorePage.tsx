import { PageScrollView } from '@/components/common/PageScrollView';
import { usePageGutter } from '@/hooks/use-header-top-inset';
import { ListRow } from '@/components/common/ListRow';
import ArrowUpLeft from 'lucide-react-native/icons/arrow-up-left';
import { useDirectionalIconStyle } from '@/i18n/direction';
import { useExploreSearchHistory } from '@/hooks/use-explore-search-history';
import { showToast } from '@/stores/toast.store';
import { tryOpenApplicationWindow } from '@/services/explore/windows';
import { ExploreDiscovery } from '@/components/napplet/ExploreDiscovery';
import { exploreService } from '@/services/explore/service';
import { useExplore } from '@/stores/explore.store';
import { websiteEntry, needsFavoriteMetadata, type ExploreEntry } from '@/services/explore/model';
import { resolveApplicationAddress } from '@/services/explore/address-search';
import { cacheApplicationAddress, discoveryStore } from '@/services/explore/discovery';
import { useApplicationFavorite } from '@/hooks/use-application-favorite';
import { useExploreShare } from '@/hooks/use-explore-share';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Keyboard, type TextInput, View } from 'react-native';
import { DelayedActivityIndicator } from '@/components/common/DelayedActivityIndicator';
import RotateCcwClock from 'lucide-react-native/icons/rotate-ccw-clock';
import { iconStrokeWidth } from '@/theme/icons';
import { Settings } from '@solar-icons/react-native/category/settings/Linear/Settings';
import { Widget } from '@solar-icons/react-native/category/settings/Linear/Widget';
import { useLocalSearchParams, useNavigation } from 'expo-router';
import {
  useExploreSearchHandoffStore,
  type ExploreSearchHandoff,
} from '@/stores/explore-search-handoff.store';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getTabBarBottomClearance } from '@/lib/layout/bottom-chrome';
import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { HeaderSearchButton } from '@/components/search/HeaderSearchButton';
import { useSystemRail } from '@/components/navigation/SystemRail';
import { useTabSearchField } from '@/components/search/tab-search-state';
import { PageSearch } from '@/components/search/PageSearch';
import { SEARCH_BAR_SCREEN_GUTTER } from '@/components/search/SearchBar';
import { FloatingIconButton } from '@/components/common/FloatingIconButton';
import { IconButton } from '@/components/common/IconButton';
import { QrScanButton, type QrScanButtonHandle } from '@/components/common/QrScanButton';
import { HeaderActionGroup } from '@/components/common/HeaderActionGroup';
import { parseApplicationAddressQuery } from '@/services/explore/address-query';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { ApplicationGrid } from '@/components/napplet/ApplicationGrid';
import { nappletService } from '@/services/napplet/service';
import { useActiveAccount } from '@/stores/active-account.store';
import { searchFieldLayout, spacing, uiDensity, useThemeColors } from '@/theme';

type Props = {
  focused: boolean;
  openRoute: (href: string) => void;
};

const toastTarget = 'primary';

export function ExplorePage({ focused, openRoute }: Props) {
  const account = useActiveAccount((s) => s.activePubkey);
  const [accepted, setAccepted] = useState<ExploreSearchHandoff | null>(null);
  const { searchHandoff } = useLocalSearchParams<{ searchHandoff?: string }>();
  const pending = useExploreSearchHandoffStore((state) => state.pending);
  const routeId = typeof searchHandoff === 'string' ? Number(searchHandoff) : NaN;
  const incoming =
    pending?.account === account && (focused || pending.id === routeId) ? pending : null;
  // Keep the accepted request after consumption so late route params cannot
  // reset an applied or cleared discovery filter.
  if (incoming && incoming.id !== accepted?.id) {
    setAccepted(incoming);
  } else if (accepted && accepted.account !== account) {
    setAccepted(null);
  }
  const handoff = accepted?.account === account ? accepted : null;
  useEffect(() => {
    if (handoff && account) {
      useExploreSearchHandoffStore.getState().consume(handoff.id, account);
    }
  }, [account, handoff]);
  return (
    <AccountExplore
      key={`${account ?? 'signed-out'}:${handoff?.id ?? ''}`}
      account={account}
      initialAddress={handoff?.value}
      initialAction={handoff?.action}
      focused={focused}
      openRoute={openRoute}
    />
  );
}
function AccountExplore({
  account,
  initialAddress,
  initialAction,
  focused,
  openRoute,
}: Props & {
  account: string | null;
  initialAddress?: string;
  initialAction?: ExploreSearchHandoff['action'];
}) {
  // A new handoff chooses its own section. A layout remount restores the
  // section and filter that produced the currently visible search results.
  const restore = !initialAction && !initialAddress;
  const [scope, setScope] = useTabSearchField(
    'exploreScope',
    initialAction ? 'discover' : 'my-apps',
    { restore },
  );
  const discovery = scope === 'discover';
  const [discoveryFilter, setDiscoveryFilter] = useTabSearchField('exploreFilter', initialAction, {
    restore,
  });
  const actionFilter = discovery ? discoveryFilter : undefined;
  const c = useThemeColors();
  const gutter = usePageGutter(SEARCH_BAR_SCREEN_GUTTER);
  const { t } = useTranslation();
  const state = useExplore();
  const share = useExploreShare(account);
  const setFavorite = useApplicationFavorite(account, toastTarget);
  const desktop = useMemo(
    () =>
      state.entries
        .filter((a) => a.desktopPosition !== null)
        .sort((a, b) => a.desktopPosition! - b.desktopPosition!),
    [state.entries],
  );
  const [query, setQuery] = useTabSearchField('exploreQuery', '');
  const [searchActive, setSearchActive] = useTabSearchField('exploreActive', false);
  const [scan, setScan] = useState<{ value: string; title?: string } | null>(() =>
    initialAddress ? { value: initialAddress } : null,
  );
  const { suggestions } = useExploreSearchHistory(account, searchActive, query);
  const rail = useSystemRail(true);
  const qrScanRef = useRef<QrScanButtonHandle>(null);
  const searchInput = useRef<TextInput>(null);
  const directionalIconStyle = useDirectionalIconStyle();
  const navigation = useNavigation();
  const openSearch = useCallback(() => setSearchActive(true), [setSearchActive]);
  const focusSearch = useCallback(() => searchInput.current?.focus(), []);
  const closeSearch = useCallback(() => {
    setScan(null);
    setQuery('');
    setSearchActive(false);
    Keyboard.dismiss();
  }, [setQuery, setSearchActive]);
  const searching = query.trim().length > 0;
  const [settledScan, setSettledScan] = useState<typeof scan>(null);
  const scanLoading = scan !== null && scan !== settledScan;
  const showError = useCallback(
    (key: string) => {
      showToast(t(key.startsWith('applications.') ? key : 'applications.request_failed'), {
        variant: 'error',
        target: toastTarget,
      });
    },
    [t],
  );
  const reportBackgroundError = useEffectEvent((error: unknown) => {
    console.warn('[explore] My apps load failed', error);
    showError('applications.request_failed');
  });
  const changeQuery = useCallback(
    (value: string) => {
      setScan(null);
      setQuery(value);
    },
    [setQuery],
  );
  const clearance = useScreenHeaderClearance();
  const { bottom } = useSafeAreaInsets();
  const bottomInset = getTabBarBottomClearance(bottom);
  const needsFavorites = !discovery || state.account !== account || !state.loaded;
  useEffect(() => {
    if (account && focused && needsFavorites)
      void exploreService
        .activate(account, { refresh: !discovery })
        .catch((error) => reportBackgroundError(error));
  }, [account, discovery, focused, needsFavorites]);
  useEffect(() => {
    if (account && focused && searching && !discovery && state.loaded && state.account === account)
      void exploreService
        .loadFavoriteSearchMetadata(account)
        .catch((error) => reportBackgroundError(error));
  }, [account, focused, searching, discovery, state.loaded, state.account]);
  const loadMoreFavorites = useCallback(() => {
    if (account)
      void exploreService
        .loadMoreFavorites(account)
        .catch(() => showError('applications.request_failed'));
  }, [account, showError]);
  const open = useCallback(
    async (app: ExploreEntry) => {
      let stage = 'resolve-metadata';
      try {
        if (needsFavoriteMetadata(app))
          app = await exploreService.resolveFavorite(app, account ?? '');
        stage = 'open-window';
        if (await tryOpenApplicationWindow(app, account ?? '')) return;
        stage = 'prepare-inline';
        if (app.kind === 'website') app = await exploreService.resolveFavorite(app, account ?? '');
        if (app.release) {
          await nappletService.activateAccount(account ?? '');
          const runId = nappletService.prepareOpen(app.release, account ?? '');
          openRoute(`/napplet-run?runId=${runId}`);
        } else {
          const runId = exploreService.prepare(app, account ?? '');
          openRoute(`/explore-run?runId=${runId}`);
        }
      } catch (error) {
        console.warn('[explore] Application launch failed', { stage, kind: app.kind }, error);
        showError('applications.request_failed');
      }
    },
    [account, openRoute, showError],
  );
  const showSearchDetails = useCallback(
    (app: ExploreEntry) => {
      openRoute(
        `/explore-details?key=${encodeURIComponent(app.key)}&catalog=1${actionFilter ? '&discovery=napps' : ''}`,
      );
    },
    [openRoute, actionFilter],
  );
  const showFavoriteDetails = useCallback(
    (app: ExploreEntry) => {
      openRoute(`/explore-details?key=${encodeURIComponent(app.key)}`);
    },
    [openRoute],
  );
  const resolveScan = useEffectEvent(
    async (request: NonNullable<typeof scan>, signal: AbortSignal) => {
      const address = parseApplicationAddressQuery(request.value);
      if (!account || !address || address.type === 'invalid') {
        showError('applications.invalid_manifest');
        setSettledScan(request);
        return;
      }
      try {
        if (address.type === 'website') {
          await open(websiteEntry(address.key, request.title));
        } else {
          const discovery = discoveryStore.getState();
          const entries = [
            ...state.entries,
            ...discovery.entries,
            ...(discovery.addressCache.account === account ? discovery.addressCache.entries : []),
          ];
          const app = await resolveApplicationAddress(account, address, entries, signal);
          if (signal.aborted) return;
          cacheApplicationAddress(account, app);
          showSearchDetails(app);
        }
      } catch (error) {
        if (!signal.aborted)
          showError(
            error instanceof Error &&
              ['applications.not_found', 'applications.invalid_manifest'].includes(error.message)
              ? error.message
              : 'applications.request_failed',
          );
      } finally {
        if (!signal.aborted) setSettledScan(request);
      }
    },
  );
  useEffect(() => {
    if (!scan || !account || !state.loaded || state.account !== account) return;
    const controller = new AbortController();
    // Let the scanner close and loading feedback paint before resolving a manifest.
    const timer = setTimeout(() => {
      void resolveScan(scan, controller.signal);
    }, 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [scan, account, state.loaded, state.account]);
  useEffect(() => {
    return navigation.addListener('tabPress' as never, () => {
      const state = navigation.getState();
      if (state?.routes[state.index]?.name === 'explore' && searchActive) closeSearch();
    });
  }, [navigation, searchActive, closeSearch]);
  const action = useCallback(
    (app: ExploreEntry, index: number | null) => {
      if (index === null) return setFavorite(app, false);
      return exploreService
        .move(app, index, account ?? '')
        .catch(() => showError('applications.request_failed'));
    },
    [account, setFavorite, showError],
  );
  const toggleFavorite = useCallback(
    (app: ExploreEntry) => {
      return setFavorite(app, !desktop.some((item) => item.key === app.key));
    },
    [setFavorite, desktop],
  );
  const showPermissions = useCallback(
    (app: ExploreEntry) => {
      openRoute(
        app.release
          ? `/napplet-permissions/${app.release.event.id}`
          : `/explore-details?key=${encodeURIComponent(app.key)}&permissions=1${actionFilter ? '&discovery=napps' : ''}`,
      );
    },
    [openRoute, actionFilter],
  );
  const handleScan = (data: string) => {
    closeSearch();
    const value = data.trim();
    const address = parseApplicationAddressQuery(value);
    if (!address || address.type === 'invalid') {
      showError('applications.invalid_manifest');
      return;
    }
    setScan({ value });
  };
  const restingHeader = <View style={{ height: clearance }} />;
  const history = suggestions.length ? (
    <View style={{ paddingHorizontal: gutter }}>
      {suggestions.map(({ address, title }) => (
        <ListRow
          key={address}
          variant="search"
          title={title}
          subtitle={address}
          icon={
            <RotateCcwClock
              size={searchFieldLayout.iconSize}
              strokeWidth={iconStrokeWidth.default}
              color={c.textMuted}
            />
          }
          onPress={() => {
            closeSearch();
            setScan({ value: address, title });
          }}
          trailing={
            <IconButton
              variant="plain"
              size={searchFieldLayout.accessorySize}
              accessibilityLabel={t('search.fill_address')}
              icon={
                <ArrowUpLeft
                  size={searchFieldLayout.iconSize}
                  strokeWidth={iconStrokeWidth.default}
                  color={c.textMuted}
                  style={directionalIconStyle}
                />
              }
              onPress={(event) => {
                event.stopPropagation();
                changeQuery(address);
                searchInput.current?.focus();
              }}
            />
          }
        />
      ))}
    </View>
  ) : null;
  return (
    <PageSearch
      active={searchActive}
      focused={focused}
      tab
      query={query}
      onChangeText={changeQuery}
      placeholder={t('applications.search_placeholder')}
      inputRef={searchInput}
      onActivate={openSearch}
      onRefocus={focusSearch}
      onClose={closeSearch}
      onSubmitEditing={() => {
        const address = parseApplicationAddressQuery(query);
        if (address && address.type !== 'invalid') setScan({ value: query });
      }}
      renderResults={(footer, topClearance) =>
        scanLoading ? (
          <DelayedActivityIndicator
            size="small"
            color={c.textMuted}
            style={{ marginTop: topClearance, padding: spacing.lg }}
          />
        ) : account && searching ? (
          <ExploreDiscovery
            actionFilter={actionFilter}
            onClearAction={() => setDiscoveryFilter(undefined)}
            query={query}
            scope={scope}
            favorites={desktop}
            account={account}
            suggestions={history}
            bottomInset={0}
            contentTopInset={topClearance}
            footer={footer}
            toastTarget={toastTarget}
            onDetails={showSearchDetails}
            onShare={share}
            onFavorite={toggleFavorite}
            onPermissions={showPermissions}
            onOpenWebsite={open}
          />
        ) : null
      }
    >
      <AppScreen
        edges={[]}
        floatingHeader={
          <>
            {rail ? (
              <QrScanButton ref={qrScanRef} showTrigger={false} onScanned={handleScan} />
            ) : null}
            <ScreenHeader
              tabRoot
              railItems={[
                {
                  label: t('applications.search_placeholder'),
                  symbol: 'Search',
                  onPress: openSearch,
                },
                {
                  label: t('conversations.scan_action'),
                  symbol: 'Scanner',
                  onPress: () => void qrScanRef.current?.open(),
                },
                {
                  label: t('settings.title'),
                  symbol: 'Settings',
                  onPress: () => openRoute('/explore-settings'),
                },
              ]}
              renderTitleControl={(availableWidth) => (
                <SegmentedControl
                  compact
                  availableWidth={availableWidth}
                  value={scope}
                  onChange={setScope}
                  options={[
                    { value: 'my-apps', label: t('applications.my_apps') },
                    { value: 'discover', label: t('applications.discover') },
                  ]}
                />
              )}
              right={
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <HeaderActionGroup>
                    <HeaderSearchButton
                      variant="plain"
                      label={t('applications.search_placeholder')}
                      onPress={openSearch}
                    />
                    <QrScanButton ref={qrScanRef} variant="plain" onScanned={handleScan} />
                  </HeaderActionGroup>
                  <FloatingIconButton
                    size={uiDensity.headerActionSize}
                    icon={<Settings size={uiDensity.headerActionIconSize} color={c.text} />}
                    accessibilityLabel={t('settings.title')}
                    onPress={() => openRoute('/explore-settings')}
                  />
                </View>
              }
            />
          </>
        }
      >
        <View style={{ flex: 1 }}>
          {scanLoading || (!discovery && (!state.loaded || state.account !== account)) ? (
            <View>
              {restingHeader}
              <DelayedActivityIndicator
                size="small"
                color={c.textMuted}
                style={{ padding: spacing.lg }}
              />
            </View>
          ) : account && discovery ? (
            <ExploreDiscovery
              actionFilter={actionFilter}
              onClearAction={() => setDiscoveryFilter(undefined)}
              scope={scope}
              favorites={desktop}
              account={account}
              header={restingHeader}
              headerHeight={clearance}
              bottomInset={bottomInset}
              toastTarget={toastTarget}
              onDetails={showSearchDetails}
              onShare={share}
              onFavorite={toggleFavorite}
              onPermissions={showPermissions}
              onOpenWebsite={open}
            />
          ) : desktop.length ? (
            <ApplicationGrid
              header={restingHeader}
              visibleCount={state.favoriteVisibleCount}
              loadingMore={state.favoritesLoadingMore}
              onLoadMore={loadMoreFavorites}
              onPermissions={showPermissions}
              onShare={share}
              onDetails={showFavoriteDetails}
              items={desktop}
              onOpen={open}
              onMove={action}
              bottomInset={bottomInset}
            />
          ) : (
            <PageScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ flexGrow: 1, paddingBottom: bottomInset }}
            >
              {restingHeader}
              {discovery ? null : <Empty />}
            </PageScrollView>
          )}
        </View>
      </AppScreen>
    </PageSearch>
  );
}
function Empty() {
  const c = useThemeColors();
  const { t } = useTranslation();
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: spacing.xl,
        gap: spacing.lg,
      }}
    >
      <Widget size={spacing['3xl']} color={c.textMuted} />
      <AppText variant="title" align="center">
        {t('applications.empty_title')}
      </AppText>
      <AppText tone="muted" align="center">
        {t('applications.empty_description')}
      </AppText>
    </View>
  );
}

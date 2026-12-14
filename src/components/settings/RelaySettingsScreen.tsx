import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, StyleSheet, View } from 'react-native';

import { AppFormScrollView } from '@/components/common/AppFormScrollView';
import { AppButton } from '@/components/common/AppButton';
import { AppCard } from '@/components/common/AppCard';
import { AppInput } from '@/components/common/AppInput';
import { AppScreen } from '@/components/common/AppScreen';
import { AppText } from '@/components/common/AppText';
import { ChromeBackdrop } from '@/components/common/ChromeBackdrop';
import { IconButton } from '@/components/common/IconButton';
import Plus from 'lucide-react-native/icons/plus';
import { ScreenHeader, useScreenHeaderClearance } from '@/components/common/ScreenHeader';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { SortableUrlList } from '@/components/common/SortableUrlList';
import { normalizeRelayUrl } from '@/lib/nostr/relay-url';
import { IS_IOS } from '@/lib/platform';
import { dmService } from '@/services/dm/dm.service';
import {
  loadAccountDmRelays,
  loadLocalWriteRelays,
  saveWriteRelays,
  saveDmRelays,
} from '@/services/relay/relay-list.service';
import { useActiveAccount } from '@/stores/active-account.store';
import { useSettingsAutosave } from '@/hooks/use-settings-autosave';
import { iconStrokeWidth } from '@/theme/icons';
import { spacing, uiDensity, useThemeColors } from '@/theme';

import {
  DEFAULT_DISCOVERY_RELAYS,
  loadDiscoveryRelays,
  saveDiscoveryRelays,
} from '@/services/explore/discovery-relays';
import { refreshDiscoverySources } from '@/services/explore/discovery';

type RelayMode = 'dm' | 'write' | 'napp' | 'napplet';
const tabsHeight = uiDensity.segmentedControlHeight + 2 * spacing.sm;
const tabsBackdropHeight = tabsHeight + spacing.lg;

const styles = StyleSheet.create({
  header: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1, pointerEvents: 'box-none' },
  tabs: {
    height: tabsHeight,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    pointerEvents: 'box-none',
  },
  tabsBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: tabsBackdropHeight,
    pointerEvents: 'none',
  },
});

export function RelaySettingsScreen({ initialDmRelay = '' }: { initialDmRelay?: string }) {
  const accountPubkey = useActiveAccount((s) => s.activePubkey);
  return (
    <RelaySettingsTabs
      key={accountPubkey}
      accountPubkey={accountPubkey}
      initialDmRelay={initialDmRelay}
    />
  );
}

function RelaySettingsTabs({
  accountPubkey,
  initialDmRelay,
}: {
  accountPubkey: string | null;
  initialDmRelay: string;
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<RelayMode>('dm');
  const [visitedWrite, setVisitedWrite] = useState(false);

  return (
    <RelaySettingsLayout
      title={t('relays.page_title')}
      tabs={
        <SegmentedControl
          value={mode}
          options={[
            { value: 'dm', label: t('relays.title') },
            { value: 'write', label: t('relays.write_title') },
          ]}
          onChange={(next) => {
            Keyboard.dismiss();
            if (next === 'write') setVisitedWrite(true);
            setMode(next);
          }}
        />
      }
    >
      <View testID="relay-panel-dm" style={{ flex: 1, display: mode === 'dm' ? 'flex' : 'none' }}>
        <RelaySettingsForm mode="dm" accountPubkey={accountPubkey} initialRelay={initialDmRelay} />
      </View>
      {visitedWrite && (
        <View
          testID="relay-panel-write"
          style={{ flex: 1, display: mode === 'write' ? 'flex' : 'none' }}
        >
          <RelaySettingsForm mode="write" accountPubkey={accountPubkey} />
        </View>
      )}
    </RelaySettingsLayout>
  );
}

export function RelaySettingsLayout({
  title,
  tabs,
  children,
}: {
  title: string;
  tabs: React.ReactNode;
  children: React.ReactNode;
}) {
  const titleClearance = useScreenHeaderClearance();
  return (
    <AppScreen
      edges={['bottom']}
      floatingHeader={
        <View style={styles.header}>
          <ScreenHeader inFlow title={title} />
          <View style={styles.tabs}>
            <View style={styles.tabsBackdrop}>
              <ChromeBackdrop
                scrollbarOcclusion="top"
                floatingFadeHeight={tabsBackdropHeight}
                topBlurExtension={IS_IOS ? 0 : undefined}
              />
            </View>
            {tabs}
          </View>
        </View>
      }
    >
      <View style={{ flex: 1, paddingTop: titleClearance }}>{children}</View>
    </AppScreen>
  );
}

export function RelaySettingsForm({
  mode,
  accountPubkey,
  initialRelay = '',
}: {
  initialRelay?: string;
  mode: RelayMode;
  accountPubkey: string | null;
}) {
  const { t } = useTranslation();
  const c = useThemeColors();

  const discoveryFormat = mode === 'napp' || mode === 'napplet' ? mode : undefined;
  const [newRelay, setNewRelay] = useState(initialRelay);
  const [error, setError] = useState<string | null>(null);
  const loadRelays = useCallback(async () => {
    if (!accountPubkey) return [];
    if (discoveryFormat) return (await loadDiscoveryRelays())[discoveryFormat];
    return (mode === 'write' ? loadLocalWriteRelays : loadAccountDmRelays)(accountPubkey);
  }, [accountPubkey, discoveryFormat, mode]);
  const {
    urls: relays,
    saveFailed,
    persist,
    loadError,
    retryLoad,
  } = useSettingsAutosave(
    discoveryFormat ? 'discovery' : mode === 'write' ? 'write' : 'dm',
    accountPubkey ? loadRelays : null,
    async (next) => {
      if (!accountPubkey) return;
      if (discoveryFormat) {
        await saveDiscoveryRelays(discoveryFormat, next);
        refreshDiscoverySources(useActiveAccount.getState().activePubkey ?? accountPubkey);
      } else {
        await (mode === 'write' ? saveWriteRelays : saveDmRelays)(accountPubkey, next);
        dmService.refreshRelayConfiguration(accountPubkey);
      }
    },
    t('relays.save_error'),
  );

  function changeRelays(next: string[]) {
    if (!relays || (!discoveryFormat && next.length === 0) || next.join('\n') === relays.join('\n'))
      return;
    void persist(next);
  }

  function handleAdd() {
    setError(null);
    const raw = newRelay.trim();
    if (!raw || !relays) return;
    let normalized: string;
    try {
      normalized = normalizeRelayUrl(raw);
    } catch (e) {
      setError((e as Error).message);
      return;
    }
    if (relays.includes(normalized)) {
      setError(t('relays.duplicate'));
      return;
    }
    changeRelays([...relays, normalized]);
    setNewRelay('');
  }

  function handleRemove(url: string) {
    if (relays) changeRelays(relays.filter((r) => r !== url));
  }

  if (!accountPubkey || !relays) {
    return (
      <View>
        {loadError && (
          <View
            style={{ padding: spacing.lg, paddingTop: tabsHeight + spacing.sm, gap: spacing.lg }}
          >
            <AppText variant="body" tone="danger" selectable>
              {loadError.message}
            </AppText>
            <AppButton label={t('common.retry')} onPress={retryLoad} />
          </View>
        )}
      </View>
    );
  }

  return (
    <AppFormScrollView
      contentContainerStyle={{
        paddingHorizontal: spacing.lg,
        paddingTop: tabsHeight + spacing.sm,
        paddingBottom: spacing['2xl'],
        gap: spacing.xl,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <AppText variant={discoveryFormat ? 'caption' : 'body'} tone="muted">
        {t(
          discoveryFormat
            ? 'applications.discovery_relays_subtitle'
            : mode === 'write'
              ? 'relays.write_subtitle'
              : 'relays.subtitle',
        )}
      </AppText>

      <View style={{ gap: discoveryFormat ? spacing.lg : spacing.xl }}>
        {discoveryFormat && (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: spacing.md,
            }}
          >
            <AppText variant="subtitle">{t('relays.page_title')}</AppText>
            <AppButton
              label={t('common.reset')}
              variant="text"
              labelVariant="caption"
              compactAxis="none"
              disabled={relays.join(',') === DEFAULT_DISCOVERY_RELAYS[discoveryFormat].join(',')}
              onPress={() => changeRelays([...DEFAULT_DISCOVERY_RELAYS[discoveryFormat]])}
            />
          </View>
        )}
        {relays.length === 0 ? (
          <AppCard>
            <Plus
              size={uiDensity.headerActionIconSize}
              strokeWidth={iconStrokeWidth.default}
              color={c.textMuted}
            />
            <AppText variant="subtitle">{t('relays.add_label')}</AppText>
            <AppText variant="body" tone="warning">
              {t(
                discoveryFormat
                  ? 'applications.discovery_relays_subtitle'
                  : mode === 'write'
                    ? 'relays.write_empty_warning'
                    : 'relays.empty_warning',
              )}
            </AppText>
          </AppCard>
        ) : (
          <SortableUrlList
            value={relays}
            onChange={changeRelays}
            onRemove={handleRemove}
            removeDisabled={!discoveryFormat && relays.length === 1}
            removeAccessibilityLabel={t('common.delete')}
          />
        )}

        <View style={{ gap: spacing.sm }}>
          <AppInput
            label={t('relays.add_label')}
            placeholder="wss://server.example.com"
            value={newRelay}
            onChangeText={setNewRelay}
            autoCapitalize="none"
            autoCorrect={false}
            error={error ?? undefined}
            onSubmitEditing={handleAdd}
            trailingAccessory={
              <IconButton
                variant="accent"
                size={uiDensity.inputHeight}
                accessibilityLabel={t('relays.add_label')}
                onPress={handleAdd}
                disabled={!newRelay.trim()}
                icon={
                  <Plus
                    strokeWidth={iconStrokeWidth.default}
                    size={uiDensity.headerActionIconSize}
                    color={newRelay.trim() ? c.accentForeground : c.textMuted}
                  />
                }
              />
            }
          />
        </View>
      </View>

      {saveFailed && (
        <View style={{ gap: spacing.sm }}>
          <AppText variant="body" tone="danger" accessibilityLiveRegion="polite" selectable>
            {t('relays.save_error')}
          </AppText>
          <AppButton
            label={t('common.retry')}
            variant="secondary"
            onPress={() => persist(relays)}
          />
        </View>
      )}
    </AppFormScrollView>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useIsFocused, usePreventRemove } from 'expo-router/react-navigation';
import { useFocusedOverlayDismiss } from '@/components/common/use-focused-overlay-dismiss';
import { isPrimaryPaneResetAction } from '@/components/navigation/responsive-stack-router';
import { NappletSurface } from '@/platform/napplet-surface';
import { exploreService } from '@/services/explore/service';
import { useExplore } from '@/stores/explore.store';
import type { ApplicationPanelPage } from '@/services/napplet/service';
import { useNapplets } from '@/stores/napplet.store';
import { ApplicationRuntimePage } from '@/components/napplet/ApplicationRuntimePage';
import { applicationPresentation } from '@/services/explore/model';
import { platform } from '@/platform';
import { IS_ANDROID, IS_ELECTRON } from '@/lib/platform';
import { showToast } from '@/stores/toast.store';
import { useTranslation } from 'react-i18next';
import { ExploreApplicationSheet } from '@/components/napplet/ExploreApplicationSheet';
export default function ExploreRunScreen() {
  const { t } = useTranslation();
  const openingWindow = useRef(false);
  const [windowPending, setWindowPending] = useState(false);
  const [panel, setPanel] = useState<ApplicationPanelPage | null>(null);
  const state = useExplore();
  const focused = useIsFocused();
  const { runId } = useLocalSearchParams<{
    runId: string;
  }>();
  const id = Number(runId);
  const { prompt, configuration, overlayActive } = useNapplets();
  const owns = state.runId === id;
  const containerId = owns ? state.containerId : null;
  const back = useCallback(() => {
    void exploreService
      .goBack(id)
      .catch((error) => console.warn('[explore] Back navigation failed', error));
  }, [id]);
  useFocusedOverlayDismiss(
    owns && !!state.entry && !panel && !prompt && !configuration && !overlayActive,
    back,
  );
  usePreventRemove(focused && owns && !!state.entry, ({ data, repeat }) => {
    if (isPrimaryPaneResetAction(data.action)) repeat();
    else back();
  });
  useFocusEffect(useCallback(() => () => exploreService.stop(id), [id]));
  useEffect(() => {
    if (owns && focused && state.loading && !state.containerId) {
      const timer = setTimeout(() => {
        void exploreService.start(id);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [id, owns, focused, state.loading, state.containerId]);
  useEffect(() => {
    if (owns && focused && !state.entry) router.back();
  }, [owns, focused, state.entry]);
  const openInWindow = async () => {
    if (!containerId || openingWindow.current) return;
    openingWindow.current = true;
    setWindowPending(true);
    try {
      await exploreService.openInWindow(id, containerId);
    } catch {
      showToast(t('applications.request_failed'), { variant: 'error' });
    } finally {
      openingWindow.current = false;
      setWindowPending(false);
    }
  };
  const canOpenWindow =
    owns &&
    (state.entry?.kind === 'website' || state.entry?.kind === 'nsite') &&
    !!(platform.napplet.windows || platform.napplet.tasks);
  const openWindowFromHeader =
    canOpenWindow &&
    ((IS_ELECTRON && !!platform.napplet.windows) || (IS_ANDROID && !!platform.napplet.tasks));
  return (
    <ApplicationRuntimePage
      containerId={containerId}
      active={focused}
      title={state.entry?.title}
      update={
        owns && state.entry && state.account
          ? {
              entry: state.entry,
              account: state.account,
              blocked: !!panel || !!prompt || !!configuration || overlayActive,
              restart: (entry) => exploreService.restart(id, entry),
            }
          : undefined
      }
      application={state.entry ? applicationPresentation(state.entry) : undefined}
      openingWindow={windowPending}
      onOpenWindow={openWindowFromHeader ? openInWindow : undefined}
      canReturnToParent={owns && state.surfaces.length > 1}
      onBack={() => exploreService.goBack(id, { closeAtRoot: state.surfaces.length > 1 })}
      navigationBlocked={!!panel || !!prompt || !!configuration || overlayActive}
      menuEnabled={!!state.containerId && owns}
      onClose={() => exploreService.stop(id)}
      onMore={() => setPanel('about')}
      download={owns ? state.download : undefined}
      loading={owns && state.loading}
      error={owns ? state.error : undefined}
      onRetry={() => exploreService.retry(id)}
      overlay={
        owns && state.entry && state.account ? (
          <ExploreApplicationSheet
            key={`${id}:${state.entry.key}`}
            entry={state.entry}
            account={state.account}
            runId={id}
            page={panel}
            onPageChange={setPanel}
            onOpenWindow={
              !openWindowFromHeader && canOpenWindow && containerId && !windowPending
                ? openInWindow
                : undefined
            }
          />
        ) : null
      }
    >
      {owns
        ? state.surfaces.map((surfaceId) => (
            <View
              key={surfaceId}
              style={[
                StyleSheet.absoluteFill,
                { opacity: surfaceId === state.containerId ? 1 : 0 },
                { pointerEvents: surfaceId === state.containerId ? 'auto' : 'none' },
              ]}
            >
              <NappletSurface
                id={surfaceId}
                visible={focused && surfaceId === state.containerId}
                obscured={!!prompt || overlayActive}
              />
            </View>
          ))
        : null}
    </ApplicationRuntimePage>
  );
}

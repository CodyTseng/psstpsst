import 'react-native-get-random-values';
import '@/i18n';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';
import { useStore } from 'zustand';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { applicationTasks, applicationTaskStore } from '@/services/explore/application-tasks';
import { applicationPresentation } from '@/services/explore/model';
import type { ApplicationPanelPage } from '@/services/napplet/service';
import { useNapplets } from '@/stores/napplet.store';
import { NappletSurface } from '@/platform/napplet-surface';
import { SystemColorSchemeProvider } from '@/theme';
import { useLanguageDirection } from '@/i18n/direction';
import { ApplicationRuntimePage } from './ApplicationRuntimePage';
import { ApplicationTaskContext, useOwnsApplicationTaskOverlays } from './ApplicationTaskContext';
import { NappletOverlays } from './NappletOverlays';
import { ExploreApplicationSheet } from './ExploreApplicationSheet';

/** A leaf React surface shares the host's account services without mounting another router. */
export function ApplicationTaskRoot({ taskId }: { taskId: string }) {
  return (
    <ApplicationTaskContext.Provider value={taskId}>
      <SystemColorSchemeProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <KeyboardProvider>
            <SafeAreaProvider>
              <ApplicationTaskContent id={taskId} />
            </SafeAreaProvider>
          </KeyboardProvider>
        </GestureHandlerRootView>
      </SystemColorSchemeProvider>
    </ApplicationTaskContext.Provider>
  );
}
function ApplicationTaskContent({ id }: { id: string }) {
  const state = useStore(applicationTaskStore, (value) => value.sessions.get(id));
  const foreground = useOwnsApplicationTaskOverlays();
  const { prompt, configuration, panel, overlayActive } = useNapplets();
  const [page, setPage] = useState<ApplicationPanelPage | null>(null);
  const [sheetActive, setSheetActive] = useState(false);
  const obscured = !!prompt || !!configuration || !!panel || overlayActive || sheetActive;
  const direction = useLanguageDirection();
  const backPending = useRef(false);
  useEffect(() => {
    void applicationTasks.start(id);
  }, [id]);
  useEffect(() => {
    if (!foreground || obscured) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!backPending.current) {
        backPending.current = true;
        void applicationTasks
          .back(id)
          .catch((error) => console.warn('[explore] Task back navigation failed', error))
          .finally(() => {
            backPending.current = false;
          });
      }
      return true;
    });
    return () => listener.remove();
  }, [foreground, obscured, id]);
  return (
    <View style={{ flex: 1, direction }}>
      <ApplicationRuntimePage
        containerId={state?.containerId}
        active={foreground}
        title={state?.entry.title}
        application={state ? applicationPresentation(state.entry) : undefined}
        update={
          state
            ? {
                entry: state.entry,
                account: state.account,
                blocked: obscured,
                restart: (entry) => applicationTasks.restart(id, entry),
              }
            : undefined
        }
        download={state?.download}
        loading={state?.loading}
        error={state?.error}
        menuEnabled={!!state?.containerId}
        onBack={() => applicationTasks.back(id, { closeAtRoot: false })}
        navigationBlocked={obscured}
        onClose={() => {
          void applicationTasks.close(id);
        }}
        onMore={() => {
          setSheetActive(true);
          setPage('about');
        }}
        onRetry={() => {
          void applicationTasks.retry(id);
        }}
        overlay={
          state ? (
            <ExploreApplicationSheet
              entry={state.entry}
              account={state.account}
              runtime={{
                isCurrent: () => {
                  const current = applicationTaskStore.getState().sessions.get(id);
                  return (
                    current === state ||
                    (state.entry.kind === 'website' &&
                      current?.entry.key === state.entry.key &&
                      current.containerId === state.containerId)
                  );
                },
                reload: () => applicationTasks.restart(id, state.entry),
                configure: () => applicationTasks.configure(id),
              }}
              page={page}
              onPageChange={setPage}
              onClosed={() => setSheetActive(false)}
            />
          ) : undefined
        }
      >
        {state?.containerId ? (
          <NappletSurface id={state.containerId} visible={foreground} obscured={obscured} />
        ) : null}
      </ApplicationRuntimePage>
      {!sheetActive ? <NappletOverlays /> : null}
    </View>
  );
}

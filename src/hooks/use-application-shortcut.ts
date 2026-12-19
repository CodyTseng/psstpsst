import { useEffect, useEffectEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { platform } from '@/platform';
import type { ApplicationTasksPort } from '@/platform/ports/application-tasks';
import { applicationEntryFromAddress } from '@/services/explore/application-address';
import { applicationTasks, applicationTaskStore } from '@/services/explore/application-tasks';
import { websiteEntry } from '@/services/explore/model';
import { nappletService } from '@/services/napplet/service';
import { useActiveAccount } from '@/stores/active-account.store';
import { showToast } from '@/stores/toast.store';

// startActivity resolves before the destination is visible. Give its first frame
// priority over mounting the inbox, but never keep the host waiting on a network load.
function waitForPresentation(tasks: ApplicationTasksPort, finish: () => void) {
  let foreground = false;
  const check = () => {
    const id = tasks.active();
    if (id) {
      foreground = true;
      if (applicationTaskStore.getState().sessions.get(id)?.loading) return;
    } else if (!foreground) return;
    finish();
  };
  const removeActive = tasks.onActive(check);
  const removeSession = applicationTaskStore.subscribe(check);
  return {
    check,
    cancel() {
      removeActive();
      removeSession();
    },
  };
}

/** Resolve the launch at the root, before the nested chat navigator mounts. */
export function useApplicationShortcut(account: string | null, enabled = true) {
  const tasks = platform.napplet.tasks;
  const shortcuts = tasks?.shortcuts;
  const ready = useActiveAccount((state) => state.status === 'ready' && !state.switchingTo);
  const [phase, setPhase] = useState<'cold' | 'warm' | null>(shortcuts ? 'cold' : null);
  const { t } = useTranslation();
  const reportFailure = useEffectEvent(() => {
    showToast(t('applications.request_failed'), { variant: 'error' });
  });

  // Onboarding already mounted the navigator. A later login is a warm handoff.
  if (enabled && ready && !account && phase) setPhase(null);

  useEffect(() => {
    if (!tasks || !shortcuts || !enabled || !ready || !account) return;
    let mounted = true;
    let sequence = 0;
    let latest = 0;
    let reading = 0;
    let waiting: ReturnType<typeof waitForPresentation> | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const cancelWait = () => {
      clearTimeout(fallback);
      fallback = undefined;
      waiting?.cancel();
      waiting = undefined;
    };
    const finish = () => {
      cancelWait();
      setPhase(null);
    };
    // Bound only the UI wait. A slow account or native call may still succeed.
    const beginWait = () => {
      cancelWait();
      fallback = setTimeout(finish, 3000);
    };
    const launch = async () => {
      const ticket = ++sequence;
      const current = () => {
        const state = useActiveAccount.getState();
        return (
          mounted &&
          ticket >= latest &&
          state.status === 'ready' &&
          !state.switchingTo &&
          state.activePubkey === account
        );
      };
      try {
        reading++;
        const address = await shortcuts.consume().finally(() => {
          reading--;
        });
        if (!current()) return;
        // A foreground notification can race the initial drain of the same intent.
        // Only a real target may supersede another launch.
        if (!address) {
          if (!latest && !reading) finish();
          return;
        }
        latest = ticket;
        setPhase((previous) => previous ?? 'warm');
        beginWait();
        // A website path may itself end in a Nostr address.
        const entry = /^https?:\/\//i.test(address)
          ? websiteEntry(address)
          : applicationEntryFromAddress(address);
        if (!entry) throw new Error('invalid-shortcut');
        await nappletService.activateAccount(account);
        if (!current()) return;
        const opened = await applicationTasks.open(entry, account, undefined, undefined, current);
        if (!current()) return;
        if (fallback === undefined) return;
        if (!opened) return finish();
        waiting = waitForPresentation(tasks, finish);
        waiting.check();
      } catch {
        if (!current()) return;
        finish();
        reportFailure();
      }
    };
    beginWait();
    const unsubscribe = shortcuts.onLaunch(launch);
    void launch();
    return () => {
      mounted = false;
      cancelWait();
      unsubscribe();
    };
  }, [account, enabled, ready, shortcuts, tasks]);

  return enabled && account && ready ? phase : null;
}

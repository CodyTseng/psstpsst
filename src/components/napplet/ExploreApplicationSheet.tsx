import type { ApplicationPanelPage } from '@/services/napplet/service';
import { useOpenPublisher } from '@/hooks/use-open-publisher';
import { platform } from '@/platform';
import { useRef } from 'react';
import { View, type TextInput } from 'react-native';
import { ApplicationShortcutEditor } from './ApplicationShortcutEditor';
import { useTranslation } from 'react-i18next';
import { BottomSheet } from '@/components/common/BottomSheet';
import { AppButton } from '@/components/common/AppButton';
import { showToast } from '@/stores/toast.store';
import { NappletPanel, NappletPanelActions } from './NappletPanel';
import { SigningAccountAvatar } from './SigningRequestDetails';
import { exploreService } from '@/services/explore/service';
import { applicationPresentation, type ExploreEntry } from '@/services/explore/model';
import { ApplicationOpenSetting } from './ApplicationOpenSetting';
import { ApplicationPanel } from './ApplicationPanel';
import { ApplicationSettings } from './ApplicationSettings';
import { ApplicationAccessControls } from './ApplicationAccessControls';
import { useExploreShare } from '@/hooks/use-explore-share';
import { contentWidth, spacing } from '@/theme';

export function ExploreApplicationSheet({
  entry,
  account,
  runId,
  runtime,
  page,
  onPageChange,
  onClosed,
  onOpenWindow,
}: {
  entry: ExploreEntry;
  account: string;
  page: ApplicationPanelPage | null;
  onPageChange(page: ApplicationPanelPage | null): void;
  onClosed?(): void;
  onOpenWindow?(): void;
} & (
  | { runId: number; runtime?: never }
  | {
      runId?: never;
      runtime: {
        isCurrent(): boolean;
        reload(): Promise<void>;
        configure(): Promise<void>;
      };
    }
)) {
  const { t } = useTranslation();
  const openPublisher = useOpenPublisher();
  const share = useExploreShare(account);
  const shortcutInput = useRef<TextInput>(null);
  const pending = useRef<(() => void) | null>(null);
  const close = () => onPageChange(null);
  const schedule = (action: () => void) => {
    pending.current = () => {
      if (runtime ? runtime.isCurrent() : exploreService.isCurrentRun(account, runId!)) action();
    };
    close();
  };
  const sourceId = exploreService.signingSource(entry);
  return (
    <BottomSheet
      visible={page !== null}
      onClose={close}
      onClosed={() => {
        const action = pending.current;
        pending.current = null;
        onClosed?.();
        action?.();
      }}
      inputFocusRef={page === 'shortcut' ? shortcutInput : undefined}
      title={t(
        page === 'shortcut'
          ? 'applications.add_to_home'
          : page === 'settings'
            ? 'applications.permissions_manage'
            : 'applications.details',
      )}
      headerAction={page === 'settings' ? <SigningAccountAvatar pubkey={account} /> : undefined}
      stepKey={page ?? undefined}
      onHeaderBack={page && page !== 'about' ? () => onPageChange('about') : undefined}
      maxWidth={contentWidth.focused}
      fixedFooter={
        page === 'about' ? (
          <NappletPanelActions
            entry={entry}
            account={account}
            onOpenExternal={
              entry.kind === 'website'
                ? () =>
                    schedule(() => {
                      void platform.urlOpener
                        .openExternalUrl(entry.address)
                        .then((opened) => {
                          if (!opened)
                            showToast(t('applications.request_failed'), { variant: 'error' });
                        })
                        .catch(() =>
                          showToast(t('applications.request_failed'), { variant: 'error' }),
                        );
                    })
                : undefined
            }
            onAction={(action) => {
              if (action === 'settings') onPageChange(action);
              else if (action === 'share') schedule(() => share(entry));
              else
                schedule(() => {
                  if (runtime)
                    void runtime
                      .reload()
                      .catch(() =>
                        showToast(t('applications.request_failed'), { variant: 'error' }),
                      );
                  else if (runId !== undefined) exploreService.reload(runId);
                });
            }}
          />
        ) : undefined
      }
    >
      {page === 'shortcut' ? (
        <ApplicationShortcutEditor
          key={entry.address}
          entry={entry}
          inputRef={shortcutInput}
          onClose={close}
        />
      ) : entry.release ? (
        <NappletPanel
          release={entry.release}
          page={page ?? 'about'}
          accountPubkey={account}
          onAction={() => schedule(() => openPublisher(entry.release!.event.pubkey))}
        />
      ) : (
        <ApplicationPanel
          application={applicationPresentation(entry)}
          page={page ?? 'about'}
          settings={
            <ApplicationSettings
              accountPubkey={account}
              access={
                entry.required.length ? (
                  <View style={{ gap: spacing.lg }}>
                    <ApplicationAccessControls
                      required={entry.required}
                      selected={entry.required}
                    />
                    {entry.kind === 'napp' && entry.required.includes('config') ? (
                      <AppButton
                        variant="secondary"
                        corner="full"
                        label={t('applications.settings')}
                        onPress={() =>
                          schedule(() => {
                            void (
                              runtime ? runtime.configure() : exploreService.configure(runId!)
                            ).catch(() =>
                              showToast(t('applications.request_failed'), { variant: 'error' }),
                            );
                          })
                        }
                      />
                    ) : null}
                  </View>
                ) : undefined
              }
              sourceId={sourceId}
              onReset={async () => {
                await exploreService.reset(entry, account);
                close();
              }}
              onUninstall={
                entry.local
                  ? async () => {
                      await exploreService.uninstallLocal(entry, account);
                      close();
                    }
                  : undefined
              }
            />
          }
          onPublisher={() => {
            if (entry.manifest) schedule(() => openPublisher(entry.manifest!.pubkey));
          }}
        />
      )}
      {page === 'about' ? (
        <ApplicationOpenSetting
          entry={entry}
          account={account}
          onOpenWindow={onOpenWindow ? () => schedule(onOpenWindow) : undefined}
          onShortcut={() => onPageChange('shortcut')}
        />
      ) : null}
    </BottomSheet>
  );
}

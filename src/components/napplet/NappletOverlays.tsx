import type { AppAuthorizationPreset } from '@/services/app-authorization/model';
import { Compass } from '@solar-icons/react-native/category/map/Linear/Compass';
import { useOpenPublisher } from '@/hooks/use-open-publisher';
import { platform } from '@/platform';
import { useEffect, useRef, useState } from 'react';
import { View, type TextInput } from 'react-native';
import { ApplicationOpenSetting } from './ApplicationOpenSetting';
import { ApplicationShortcutEditor } from './ApplicationShortcutEditor';
import { ListRow } from '@/components/common/ListRow';
import { Toggle } from '@/components/common/Toggle';
import { useApplicationChoices } from '@/hooks/use-application-choices';
import { useTranslation } from 'react-i18next';
import { useForwardDraftStore } from '@/stores/forward-draft.store';
import { fromNapplet } from '@/services/explore/model';
import { appShareAddress } from '@/services/napplet/protocol';
import { KIND_CHAT } from '@/services/crypto/nip17-gift-wrap';
import { showToast } from '@/stores/toast.store';
import { NappletPanel, NappletPanelActions, type NappletPanelAction } from './NappletPanel';
import { AppButton } from '@/components/common/AppButton';
import { AppInput } from '@/components/common/AppInput';
import { AppText } from '@/components/common/AppText';
import { ActionRow } from '@/components/common/ActionRow';
import type { ContextMenuAnchor } from '@/components/common/ContextMenu';
import { useSheetBottomInset } from '@/components/common/use-sheet-bottom-inset';
import { BottomSheet } from '@/components/common/BottomSheet';
import { nappletService, nappletStore } from '@/services/napplet/service';
import type { ConfigSchema } from '@/services/napplet/config';
import { getNappletAccountPubkey, useNapplets } from '@/stores/napplet.store';
import { contentWidth, spacing, useThemeColors } from '@/theme';
import { SigningApproval, SigningActions, SigningDurationMenu } from './SigningApproval';
import {
  SigningRequester,
  SigningAccountAvatar,
  signingRequestTitle,
} from './SigningRequestDetails';
import { ApprovalText } from './ApprovalDetails';
import { UploadApproval } from './UploadApproval';
import { CapabilityActions, CapabilityApproval } from './CapabilityApproval';
import type { QueuedPrompt } from '@/services/napplet/prompt-queue';
import type { RuntimePromptChoice } from '@/services/napplet/runtime';
import { AppAuthorizationPresetChoices } from './app-authorization-preset-choices';

import { WalletApproval } from './WalletApproval';
import { applicationChoiceFooter, applicationChoiceListEnd } from './application-choice-footer';
import { ApplicationChoiceRow } from './ApplicationChoiceRow';
import { useOwnsApplicationTaskOverlays } from './ApplicationTaskContext';

export function NappletOverlays() {
  const owns = useOwnsApplicationTaskOverlays();
  useEffect(() => {
    if (!owns) return;
    const state = nappletStore.getState();
    // A task switch can unmount the previous owner's sheet during its exit animation.
    if (state.approvalClosing || (!state.prompt && !state.configuration && !state.panel))
      nappletService.overlayClosed();
  }, [owns]);
  return owns ? <NappletOverlayContent /> : null;
}

function NappletOverlayContent() {
  const openPublisher = useOpenPublisher();
  const colors = useThemeColors();
  const bottomInset = useSheetBottomInset();
  const { prompt, approvalClosing, configuration, panel, accountPubkey, running } = useNapplets();
  const disableReload = !running;
  const disableShare = !running && !platform.napplet.windows?.isHost;
  const shortcutInput = useRef<TextInput>(null);
  const pending = useRef<(() => void) | null>(null);
  const [lastWalletPrompt, setLastWalletPrompt] = useState<QueuedPrompt | null>(null);
  const currentWalletPrompt = prompt?.wallet ? prompt : null;
  if (currentWalletPrompt !== lastWalletPrompt && (currentWalletPrompt || !approvalClosing))
    setLastWalletPrompt(currentWalletPrompt);
  const walletPrompt = currentWalletPrompt ?? (approvalClosing ? lastWalletPrompt : null);
  const { t } = useTranslation();
  const [levelChoice, setLevelChoice] = useState<{ id: string; value: AppAuthorizationPreset }>();
  const selectedLevel =
    levelChoice && levelChoice.id === prompt?.requestId ? levelChoice.value : 'routine';
  const [choice, setChoice] = useState<{ id: string; value: string }>();
  const [rememberChoice, setRememberChoice] = useState<{ id: string; value: boolean }>();
  const remember = rememberChoice?.id === prompt?.requestId && rememberChoice?.value === true;
  const [menu, setMenu] = useState<{ id: string; anchor: ContextMenuAnchor }>();
  const menuOpen = !!prompt && menu?.id === prompt.requestId;
  const duration = choice?.id === prompt?.requestId ? (choice?.value ?? 'allow') : 'allow';
  const showingPanel = prompt || configuration ? null : panel;
  const selectingApplication = prompt?.applicationSelection;
  const applicationChoices = useApplicationChoices(selectingApplication ? prompt : null);
  const accessPrompt =
    !!prompt &&
    !prompt.appAuthorizationLevel &&
    !prompt.signing &&
    !prompt.upload &&
    !selectingApplication &&
    !!(
      prompt.walletAccess ||
      prompt.capabilities ||
      prompt.application ||
      prompt.browser ||
      prompt.device ||
      prompt.crypto
    );
  const requestAccount = prompt?.signing?.accountPubkey ?? prompt?.accountPubkey;
  function discoverChoices() {
    if (!applicationChoices.canDiscover) return;
    applicationChoices.discover();
    const windows = platform.napplet.windows;
    const account = prompt?.accountPubkey;
    const filter = selectingApplication?.discovery;
    if (windows?.isHost && account && filter && getNappletAccountPubkey() === account) {
      void windows
        .action({ type: 'discover', accountPubkey: account, ...filter })
        .catch(() => showToast(t('applications.request_failed'), { variant: 'error' }));
    }
  }

  function panelAction(action: NappletPanelAction | 'settings') {
    if (!panel || !accountPubkey) return;
    if ((action === 'share' && disableShare) || (action === 'reload' && disableReload)) return;
    if (action === 'settings') {
      nappletService.openPanel(action);
      return;
    }
    const release = panel.release;
    const account = accountPubkey;
    pending.current = () => {
      if (getNappletAccountPubkey() !== account) return;
      if (action === 'publisher') openPublisher(release.event.pubkey);
      else if (action === 'share') {
        if (platform.napplet.windows?.isHost) {
          void platform.napplet.windows.action({
            type: 'share',
            accountPubkey: account,
            title: release.title,
            address: appShareAddress(release),
          });
          return;
        }
        const draftId = useForwardDraftStore.getState().start({
          accountPubkey: account,
          sourceConversationKey: null,
          messages: [{ kind: KIND_CHAT, content: appShareAddress(release), tags: [] }],
        });
        try {
          nappletService.startShare(account, release);
        } catch {
          useForwardDraftStore.getState().discard(draftId);
        }
      } else
        void nappletService
          .reload(release, account)
          .catch(() => showToast(t('applications.request_failed'), { variant: 'error' }));
    };
    nappletService.closePanel();
  }
  if (walletPrompt)
    return (
      <WalletApproval
        key={walletPrompt.requestId}
        prompt={walletPrompt}
        visible={!approvalClosing}
        onClosed={() => nappletService.overlayClosed()}
      />
    );
  return (
    <BottomSheet<RuntimePromptChoice>
      visible={!approvalClosing && (!!prompt || !!configuration || !!panel)}
      stepKey={showingPanel?.page}
      inputFocusRef={showingPanel?.page === 'shortcut' ? shortcutInput : undefined}
      onHeaderBack={
        showingPanel && showingPanel.page !== 'about'
          ? () => nappletService.openPanel('about')
          : undefined
      }
      dismissOnBackdropPress={!prompt || !!selectingApplication}
      title={
        prompt?.walletAccess
          ? t('webln.access_title')
          : prompt?.appAuthorizationLevel
            ? t('applications.app_authorization_level_title')
            : selectingApplication
              ? t('applications.open_with_title')
              : prompt?.device
                ? t(prompt.device.operation === 'save-file' ? 'common.save' : 'common.copy')
                : prompt?.crypto
                  ? t(
                      prompt.crypto.operation === 'encrypt'
                        ? 'applications.crypto_encrypt'
                        : 'applications.crypto_decrypt',
                    )
                  : prompt?.signing
                    ? signingRequestTitle(prompt.signing, t)
                    : prompt?.upload
                      ? t('applications.signing_upload')
                      : prompt?.browser
                        ? t(
                            prompt.browser.action === 'permission'
                              ? 'applications.permissions'
                              : `applications.browser_${prompt.browser.action}`,
                          )
                        : accessPrompt
                          ? t('applications.permissions')
                          : (prompt?.title ??
                            (showingPanel?.page === 'about'
                              ? t('applications.details')
                              : showingPanel?.page === 'settings'
                                ? t('applications.permissions_manage')
                                : showingPanel?.page === 'shortcut'
                                  ? t('applications.add_to_home')
                                  : t('applications.settings')))
      }
      headerAction={
        requestAccount && !selectingApplication ? (
          <SigningAccountAvatar pubkey={requestAccount} />
        ) : showingPanel?.page === 'settings' && accountPubkey ? (
          <SigningAccountAvatar pubkey={accountPubkey} />
        ) : undefined
      }
      maxWidth={contentWidth.focused}
      fixedSubheader={
        selectingApplication &&
        !!applicationChoices.choices.length &&
        prompt &&
        (selectingApplication.discovery || selectingApplication.intent) ? (
          <ListRow
            variant="card"
            verticalPadding="sm"
            title={t('applications.always_open_type')}
            subtitle={selectingApplication.discovery?.name ?? selectingApplication.intent!}
            subtitleMultiline
            onPress={() => setRememberChoice({ id: prompt.requestId, value: !remember })}
            accessibilityRole="switch"
            accessibilityState={{ checked: remember }}
            accessibilityLabel={`${t('applications.always_open_type')}, ${selectingApplication.discovery?.name ?? selectingApplication.intent!}`}
            trailing={<Toggle value={remember} />}
          />
        ) : undefined
      }
      listProps={
        selectingApplication && prompt
          ? {
              data: applicationChoices.choices,
              keyExtractor: (choice) => choice.key,
              initialNumToRender: 8,
              ListEmptyComponent:
                applicationChoices.loading ||
                applicationChoices.error ||
                applicationChoices.hasMore ? null : (
                  <View
                    style={{
                      alignItems: 'center',
                      paddingHorizontal: spacing.lg,
                      paddingVertical: spacing.sm,
                      gap: spacing.md,
                    }}
                  >
                    <Compass size={spacing['2xl']} color={colors.textMuted} />
                    <AppText variant="title" align="center">
                      {selectingApplication.discovery
                        ? t('applications.no_compatible_apps')
                        : t('applications.handler_closed')}
                    </AppText>
                  </View>
                ),
              onEndReached: applicationChoices.more,
              onEndReachedThreshold: 0.3,
              ...applicationChoiceListEnd(
                bottomInset,
                selectingApplication.discovery && prompt.accountPubkey
                  ? applicationChoiceFooter(
                      { ...applicationChoices, discover: discoverChoices },
                      t,
                      colors.textMuted,
                    )
                  : null,
              ),
              renderItem: ({ item }) => (
                <ApplicationChoiceRow
                  choice={item}
                  requestId={prompt.requestId}
                  remember={remember}
                />
              ),
            }
          : undefined
      }
      scrollResetKey={prompt?.requestId ?? (configuration ? 'configuration' : undefined)}
      onClosed={() => {
        nappletService.overlayClosed();
        const work = pending.current;
        pending.current = null;
        work?.();
      }}
      onClose={() => {
        if (menuOpen) {
          setMenu(undefined);
          return;
        }
        if (prompt) {
          nappletService.answer(prompt.requestId, false);
          return;
        }
        nappletService.closeConfiguration();
        if (!prompt && !configuration) nappletService.closePanel();
      }}
      modalOverlay={
        prompt && menuOpen && menu ? (
          <SigningDurationMenu
            anchor={menu.anchor}
            duration={duration}
            onChange={(value) => setChoice({ id: prompt.requestId, value })}
            onClose={() => setMenu(undefined)}
          />
        ) : undefined
      }
      fixedFooter={
        prompt?.appAuthorizationLevel ? (
          <ActionRow
            layout="vertical"
            confirm={{
              label: t('applications.app_authorization_level_continue'),
              onPress: () => nappletService.answer(prompt.requestId, selectedLevel),
            }}
          />
        ) : prompt?.signing || accessPrompt ? (
          <View style={{ gap: spacing.sm }}>
            {prompt?.signing ? (
              <SigningActions
                prompt={prompt}
                duration={duration}
                menuOpen={menuOpen}
                onMenuChange={(anchor) =>
                  setMenu(anchor ? { id: prompt.requestId, anchor } : undefined)
                }
              />
            ) : prompt ? (
              <CapabilityActions
                prompt={prompt}
                duration={duration}
                menuOpen={menuOpen}
                onMenuChange={(anchor) =>
                  setMenu(anchor ? { id: prompt.requestId, anchor } : undefined)
                }
              />
            ) : null}
          </View>
        ) : showingPanel?.page === 'about' ? (
          <NappletPanelActions
            entry={fromNapplet(showingPanel.release)}
            disableShare={disableShare}
            disableReload={disableReload}
            account={accountPubkey}
            onAction={panelAction}
          />
        ) : undefined
      }
    >
      {selectingApplication ? null : prompt ? (
        <>
          {prompt.requester && !prompt.application ? (
            <View style={{ gap: spacing.xs }}>
              <ApprovalText>{prompt.requester.title}</ApprovalText>
              <ApprovalText variant="caption" tone="muted">
                {prompt.requester.origin}
              </ApprovalText>
            </View>
          ) : null}
          {prompt.app || prompt.application ? (
            <SigningRequester app={prompt.app} application={prompt.application} />
          ) : null}
          {prompt.appAuthorizationLevel ? (
            <AppAuthorizationPresetChoices
              value={selectedLevel}
              onChange={(value) => setLevelChoice({ id: prompt.requestId, value })}
            />
          ) : prompt.upload ? (
            <UploadApproval prompt={prompt} hideActions={!!prompt.signing} />
          ) : prompt.signing ? (
            <SigningApproval
              key={prompt.requestId}
              prompt={prompt}
              value={duration}
              onChange={(value) => setChoice({ id: prompt.requestId, value })}
              hideActions
            />
          ) : accessPrompt ? (
            <CapabilityApproval key={prompt.requestId} prompt={prompt} hideActions />
          ) : (
            <>
              <ApprovalText>{prompt.detail}</ApprovalText>
              {prompt.choices ? (
                <>
                  {prompt.choices.map((option) => (
                    <AppButton
                      key={option.key}
                      variant="secondary"
                      corner="full"
                      label={option.title}
                      onPress={() => nappletService.answer(prompt.requestId, option.key)}
                    />
                  ))}
                  <AppButton
                    variant="floating"
                    size="md"
                    fullWidth
                    label={t('common.cancel')}
                    onPress={() => nappletService.answer(prompt.requestId, false)}
                  />
                </>
              ) : (
                <ActionRow
                  layout="horizontal"
                  confirm={{
                    label: t('applications.allow'),
                    onPress: () => nappletService.answer(prompt.requestId, 'allow'),
                  }}
                  dismiss={{
                    label: t('common.cancel'),
                    onPress: () => nappletService.answer(prompt.requestId, false),
                  }}
                />
              )}
            </>
          )}
        </>
      ) : configuration ? (
        <ConfigEditor key={configuration.requestId ?? 'napplet'} configuration={configuration} />
      ) : panel?.page === 'shortcut' ? (
        <ApplicationShortcutEditor
          entry={fromNapplet(panel.release)}
          inputRef={shortcutInput}
          onClose={() => nappletService.closePanel()}
        />
      ) : panel && accountPubkey ? (
        <NappletPanel
          key={`${accountPubkey}:${panel.release.eventKey}:${panel.release.hash}:${panel.page}`}
          release={panel.release}
          page={panel.page}
          accountPubkey={accountPubkey}
          onAction={panelAction}
        />
      ) : null}
      {showingPanel?.page === 'about' && accountPubkey ? (
        <ApplicationOpenSetting
          entry={fromNapplet(showingPanel.release)}
          account={accountPubkey}
          onShortcut={() => nappletService.openPanel('shortcut')}
        />
      ) : null}
    </BottomSheet>
  );
}
function ConfigEditor({
  configuration,
}: {
  configuration: { schema: ConfigSchema; values: Record<string, unknown> };
}) {
  const [values, setValues] = useState(configuration.values);
  const [error, setError] = useState(false);
  const { t } = useTranslation();
  const c = useThemeColors();
  return (
    <>
      <ConfigFields
        schema={configuration.schema}
        value={values}
        onChange={(next) => setValues(next as Record<string, unknown>)}
      />
      {error ? (
        <AppText style={{ color: c.danger }}>{t('applications.invalid_settings')}</AppText>
      ) : null}
      <ActionRow
        layout="vertical"
        confirm={{
          label: t('common.save'),
          onPress: () => {
            void nappletService.saveConfiguration(values).catch(() => setError(true));
          },
        }}
        dismiss={{ label: t('common.cancel'), onPress: () => nappletService.closeConfiguration() }}
      />
    </>
  );
}

function ConfigFields({
  schema,
  value,
  onChange,
  label,
}: {
  schema: ConfigSchema;
  value: unknown;
  onChange: (value: unknown) => void;
  label?: string;
}) {
  const c = useThemeColors();
  const { t } = useTranslation();
  if (schema.type === 'object')
    return (
      <View style={{ gap: spacing.md }}>
        {Object.entries(schema.properties ?? {}).map(([key, child]) => (
          <ConfigFields
            key={key}
            schema={child}
            value={(value as Record<string, unknown>)?.[key]}
            label={child.title ?? key}
            onChange={(next) => onChange({ ...(value as object), [key]: next })}
          />
        ))}
      </View>
    );
  if (schema.type === 'boolean')
    return (
      <AppButton
        variant="secondary"
        label={`${label}: ${t(value ? 'applications.yes' : 'applications.no')}`}
        onPress={() => onChange(!value)}
      />
    );
  if (schema.enum)
    return (
      <View style={{ gap: spacing.sm }}>
        <AppText>{label}</AppText>
        {schema.enum.map((item, index) => (
          <AppButton
            key={index}
            variant="secondary"
            selected={JSON.stringify(value) === JSON.stringify(item)}
            label={String(item)}
            onPress={() => onChange(item)}
          />
        ))}
      </View>
    );
  return (
    <AppInput
      label={label}
      description={schema.description}
      value={value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)}
      onChangeText={(next) => {
        if (schema.type === 'array') {
          try {
            onChange(JSON.parse(next));
          } catch {
            onChange(next);
          }
        } else
          onChange(schema.type === 'number' || schema.type === 'integer' ? Number(next) : next);
      }}
      style={{ color: c.text }}
    />
  );
}

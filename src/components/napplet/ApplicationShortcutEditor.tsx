import { useRef, useState, type RefObject } from 'react';
import { View, type TextInput } from 'react-native';
import { truncateTitle } from '@/lib/page-title';
import { captureRef } from 'react-native-view-shot';
import { useTranslation } from 'react-i18next';
import { AppInput } from '@/components/common/AppInput';
import { AppButton } from '@/components/common/AppButton';
import { platform } from '@/platform';
import { applicationCopyAddress, type ExploreEntry } from '@/services/explore/model';
import { spacing } from '@/theme';
import { ApplicationIcon } from './ApplicationIcon';

const MAX_NAME = 80;

export function ApplicationShortcutEditor({
  entry,
  inputRef,
  onClose,
}: {
  entry: ExploreEntry;
  inputRef: RefObject<TextInput | null>;
  onClose(): void;
}) {
  const { t } = useTranslation();
  const icon = useRef<View>(null);
  const [editedName, setName] = useState<string>();
  const name = editedName ?? truncateTitle(entry.title.trim(), MAX_NAME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const label = name.trim();
  async function save() {
    const input = inputRef.current;
    if (!label || busy || !input) return;
    setBusy(true);
    setError(undefined);
    try {
      const image = icon.current
        ? await captureRef(icon.current, {
            format: 'png',
            result: 'base64',
            width: 144,
            height: 144,
          }).catch(() => null)
        : null;
      if (inputRef.current !== input) return;
      const requested = await platform.napplet.tasks?.shortcuts?.request(
        applicationCopyAddress(entry),
        label,
        image,
      );
      if (inputRef.current !== input) return;
      if (requested) onClose();
      else setError(t('applications.shortcut_unavailable'));
    } catch {
      setError(t('applications.request_failed'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: spacing.lg }}>
      <View style={{ alignItems: 'center' }}>
        <ApplicationIcon release={entry} iconRef={icon} />
      </View>
      <AppInput
        ref={inputRef}
        label={t('applications.shortcut_name')}
        value={name}
        onChangeText={setName}
        selectTextOnFocus
        maxLength={MAX_NAME}
        editable={!busy}
        returnKeyType="done"
        onSubmitEditing={save}
        error={error}
      />
      <AppButton
        label={t('common.save')}
        corner="full"
        loading={busy}
        disabled={!label || busy}
        onPress={save}
      />
    </View>
  );
}

import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { IS_ELECTRON } from '@/lib/platform';
import { platform } from '@/platform';
import type { SaveResult } from '@/services/files/media-save.service';

export function useSaveFeedback() {
  const { t } = useTranslation();
  return async (result: SaveResult, savesToLibrary: boolean) => {
    if (result === 'cancelled' || (result === 'saved' && (!savesToLibrary || IS_ELECTRON))) return;
    const title =
      result === 'denied'
        ? t('attach.save_permission')
        : result === 'failed'
          ? t('attach.save_failed')
          : t('attach.saved');
    await platform.confirmationDialog.notify({ title, okLabel: t('common.ok') });
  };
}

/** The toolbar and context menu share one in-flight save. */
export function useMediaSave() {
  const report = useSaveFeedback();
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  async function saveToLibrary(save: () => Promise<SaveResult>) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    try {
      await report(await save(), true);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return { saving, saveToLibrary };
}

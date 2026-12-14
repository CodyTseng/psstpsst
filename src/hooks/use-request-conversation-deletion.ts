import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { dmService } from '@/services/dm/dm.service';
import { scheduleConversationDeletion } from '@/stores/conversation-deletion.store';
import { showToast } from '@/stores/toast.store';

export function useRequestConversationDeletion(accountPubkey: string | null) {
  const { t } = useTranslation();
  return useCallback(
    (conversationKey: string) => {
      if (!accountPubkey) return;
      const boundary = dmService
        .captureConversationDeletion(accountPubkey, conversationKey)
        .catch(() => null);
      scheduleConversationDeletion(accountPubkey, conversationKey, {
        commit: async () => {
          const captured = await boundary;
          if (!captured) throw new Error('Could not capture conversation deletion boundary');
          return dmService.deleteConversation(accountPubkey, conversationKey, captured);
        },
        onError: () =>
          showToast(t('conversations.delete_failed'), { target: 'primary', variant: 'error' }),
      });
    },
    [accountPubkey, t],
  );
}

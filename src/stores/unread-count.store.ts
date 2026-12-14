import { useStore } from 'zustand';

import type { ConversationSnapshot } from '@/lib/conversation/conversation-snapshot-cache';
import { unreadCountStore } from '@/services/conversation/unread-count.service';

/** React binding for the service-owned active-account unread read model. */
export function useUnreadCount(accountPubkey: string, enabled = true): number {
  return useStore(unreadCountStore, (state) =>
    enabled && canShowUnreadCount(state, accountPubkey) ? state.count : 0,
  );
}

export function useOtherConversationUnreadCount(
  accountPubkey: string,
  conversationKey: string | undefined,
  conversationSnapshot: ConversationSnapshot | null,
): number {
  return useStore(unreadCountStore, (state) => {
    if (!conversationKey || !canShowUnreadCount(state, accountPubkey)) return 0;
    if (state.excludedConversationKey === conversationKey) return state.count;
    // Until the new aggregate arrives, subtract the cached row only if it
    // contributed to the inbox total. A cold route has no known deduction.
    if (!conversationSnapshot) return 0;
    const contributed =
      conversationSnapshot.hasReplied &&
      !conversationSnapshot.deleted &&
      !conversationSnapshot.muted;
    return Math.max(0, state.fullCount - (contributed ? conversationSnapshot.unreadCount : 0));
  });
}

function canShowUnreadCount(
  state: ReturnType<typeof unreadCountStore.getState>,
  accountPubkey: string,
): boolean {
  return (
    state.indicatorsResolved && state.indicatorsEnabled && state.accountPubkey === accountPubkey
  );
}

export function useUnreadIndicatorPreference() {
  const enabled = useStore(unreadCountStore, (state) => state.indicatorsEnabled);
  const resolved = useStore(unreadCountStore, (state) => state.indicatorsResolved);
  return { enabled, resolved };
}

export function useUnreadIndicatorsEnabled(): boolean {
  return useStore(unreadCountStore, (state) => state.indicatorsResolved && state.indicatorsEnabled);
}

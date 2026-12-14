import { create } from 'zustand';

export const UNDO_WINDOW_MS = 5000;

type PendingDeletion = {
  commit: () => Promise<number | null | undefined>;
  onError: () => void;
};

type HiddenConversations = ReadonlyMap<string, { cutoff: number | null } | null>;

type State = {
  deadline: number | null;
  hidden: HiddenConversations;
};

export const useConversationDeletionStore = create<State>(() => ({
  deadline: null,
  hidden: new Map(),
}));

const pending = new Map<string, PendingDeletion>();
let timer: ReturnType<typeof setTimeout> | undefined;

function conversationId(accountPubkey: string, conversationKey: string): string {
  return `${accountPubkey}:${conversationKey}`;
}

export function isConversationDeletionHidden(
  hidden: HiddenConversations,
  row: { accountPubkey: string; conversationKey: string; deletedOrderAt: number | null },
): boolean {
  const entry = hidden.get(conversationId(row.accountPubkey, row.conversationKey));
  if (entry === undefined) return false;
  // A committed deletion can race a list refresh. Keep suppressing stale rows,
  // while allowing a fresh row with the durable cutoff to reopen the chat.
  if (!entry || entry.cutoff === null) return true;
  return row.deletedOrderAt === null || row.deletedOrderAt < entry.cutoff;
}

function settle(key: string, cutoff?: number | null) {
  const hidden = new Map(useConversationDeletionStore.getState().hidden);
  if (cutoff === undefined) hidden.delete(key);
  else hidden.set(key, { cutoff });
  useConversationDeletionStore.setState({ hidden });
}

function commitPending() {
  const entries = [...pending];
  pending.clear();
  useConversationDeletionStore.setState({ deadline: null });
  for (const [key, { commit, onError }] of entries) {
    void commit().then(
      (cutoff) => settle(key, cutoff),
      () => {
        settle(key);
        onError();
      },
    );
  }
}

export function scheduleConversationDeletion(
  accountPubkey: string,
  conversationKey: string,
  deletion: PendingDeletion,
): void {
  const key = conversationId(accountPubkey, conversationKey);
  const deadline = useConversationDeletionStore.getState().deadline;
  if (deadline !== null && Date.now() >= deadline) {
    clearTimeout(timer);
    commitPending();
  }
  const current = useConversationDeletionStore.getState();
  if (current.hidden.get(key) === null) return;

  clearTimeout(timer);
  pending.set(key, deletion);
  const hidden = new Map(current.hidden).set(key, null);
  const nextDeadline = Date.now() + UNDO_WINDOW_MS;
  timer = setTimeout(commitPending, UNDO_WINDOW_MS);
  useConversationDeletionStore.setState({ deadline: nextDeadline, hidden });
}

export function undoPendingConversationDeletion(): void {
  const { deadline, hidden } = useConversationDeletionStore.getState();
  if (deadline === null) return;
  clearTimeout(timer);
  if (Date.now() >= deadline) {
    commitPending();
    return;
  }
  const visible = new Map(hidden);
  for (const key of pending.keys()) visible.delete(key);
  pending.clear();
  useConversationDeletionStore.setState({ deadline: null, hidden: visible });
}

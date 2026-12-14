import {
  isConversationDeletionHidden,
  scheduleConversationDeletion,
  undoPendingConversationDeletion,
  useConversationDeletionStore,
} from '../conversation-deletion.store';

const hidden = (key: string, cutoff: number | null = null, accountPubkey = 'account') =>
  isConversationDeletionHidden(useConversationDeletionStore.getState().hidden, {
    accountPubkey,
    conversationKey: key,
    deletedOrderAt: cutoff,
  });

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  undoPendingConversationDeletion();
  useConversationDeletionStore.setState({ hidden: new Map(), deadline: null });
  jest.useRealTimers();
});

it('hides rows immediately and undoes all scheduled removals without touching history', async () => {
  const deletion = { commit: jest.fn(async () => 5000), onError: jest.fn() };
  scheduleConversationDeletion('account', 'first', deletion);
  expect(hidden('first')).toBe(true);
  expect(hidden('first', null, 'another')).toBe(false);
  await jest.advanceTimersByTimeAsync(3000);
  scheduleConversationDeletion('account', 'second', deletion);
  expect(hidden('first')).toBe(true);
  expect(hidden('second')).toBe(true);
  await jest.advanceTimersByTimeAsync(4999);
  expect(deletion.commit).not.toHaveBeenCalled();
  undoPendingConversationDeletion();
  expect(hidden('first')).toBe(false);
  expect(hidden('second')).toBe(false);
  await jest.advanceTimersByTimeAsync(5000);
  expect(deletion.commit).not.toHaveBeenCalled();
});

it('keeps a stale row hidden across commit and accepts the reopened conversation', async () => {
  let finish!: (cutoff: number) => void;
  const commit = jest.fn(
    () =>
      new Promise<number>((resolve) => {
        finish = resolve;
      }),
  );
  const deletion = { commit, onError: jest.fn() };
  scheduleConversationDeletion('account', 'first', deletion);
  scheduleConversationDeletion('account', 'first', deletion);
  await jest.advanceTimersByTimeAsync(4999);
  expect(commit).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(useConversationDeletionStore.getState().deadline).toBeNull();
  undoPendingConversationDeletion();
  expect(hidden('first')).toBe(true);

  finish(5000);
  await Promise.resolve();
  expect(hidden('first', 4000)).toBe(true);
  expect(hidden('first', 5000)).toBe(false);
});

it('restores the row if permanent deletion fails', async () => {
  const onError = jest.fn();
  scheduleConversationDeletion('account', 'first', {
    commit: async () => {
      throw new Error('Database is unavailable');
    },
    onError,
  });
  await jest.advanceTimersByTimeAsync(5000);
  expect(hidden('first')).toBe(false);
  expect(onError).toHaveBeenCalledTimes(1);
});

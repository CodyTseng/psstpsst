import { db } from '@/db/client';

import {
  getMainInboxUnreadCount,
  refreshUnreadIndicator,
  unreadCountService,
  unreadCountStore,
} from '../unread-count.service';

const mockSetCount = jest.fn(async (_count: number) => {});
let mockTotal: number | string | null = 0;
let mockExcluded: number | string | null = 0;
let mockWhere: jest.Mock;
let mockShouldNotifyNow = false;
let mockDatabaseListener: ((event: { tableName?: string }) => void) | null = null;

jest.mock('@/db/client', () => ({
  db: {
    select: jest.fn(() => ({
      from: jest.fn(() => ({
        where: (...args: unknown[]) => mockWhere(...args),
      })),
    })),
  },
}));

const mockSelect = jest.mocked(db.select);

jest.mock('@/platform', () => ({
  platform: {
    database: {
      addChangeListener: jest.fn((listener: (event: { tableName?: string }) => void) => {
        mockDatabaseListener = listener;
        return () => {
          mockDatabaseListener = null;
        };
      }),
    },
    notifications: {
      shouldNotifyNow: () => mockShouldNotifyNow,
    },
  },
}));

jest.mock('@/services/unread-indicator.service', () => ({
  syncUnreadIndicator: (count: number) => mockSetCount(count),
}));

jest.mock('@/services/notifications/notification-prefs', () => ({
  getUnreadIndicatorsEnabled: jest.fn(async () => true),
  setUnreadIndicatorsEnabled: jest.fn(async () => {}),
}));

/** Whether the conditional sum binds the requested conversation. */
function lastSelectBindsParam(value: string): boolean {
  const fields = mockSelect.mock.calls.at(-1)?.[0] as { excluded?: unknown } | undefined;
  const stack = [fields?.excluded];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === value) return true;
    if (!node || typeof node !== 'object') continue;

    const record = node as { encoder?: unknown; value?: unknown; queryChunks?: unknown };
    if (record.encoder !== undefined && record.value === value) return true;
    if (Array.isArray(record.queryChunks)) stack.push(...record.queryChunks);
  }
  return false;
}

describe('unread count service', () => {
  beforeEach(async () => {
    mockTotal = 0;
    mockExcluded = 0;
    mockShouldNotifyNow = false;
    mockWhere = jest.fn(async () => [
      { total: mockTotal, excluded: lastSelectBindsParam('peer-a') ? mockExcluded : 0 },
    ]);
    mockSelect.mockClear();
    mockSetCount.mockClear();
    await unreadCountService.setIndicatorsEnabled(true);
    mockSetCount.mockClear();
  });

  afterEach(async () => {
    // Backstop cleanup: even a failing test must not leak its active
    // conversation (or pending refresh timer) into the next one.
    jest.useFakeTimers();
    unreadCountService.setActiveConversation(null);
    await jest.runAllTimersAsync();
    jest.useRealTimers();
  });

  it('normalizes the SQLite sum result to a number', async () => {
    mockTotal = '12';

    await expect(getMainInboxUnreadCount('account')).resolves.toBe(12);
  });

  it('excludes a conversation from the total when asked', async () => {
    await getMainInboxUnreadCount('account');
    expect(lastSelectBindsParam('peer-a')).toBe(false);

    mockTotal = '11';
    mockExcluded = '4';
    await expect(getMainInboxUnreadCount('account', 'peer-a')).resolves.toBe(7);
    expect(lastSelectBindsParam('peer-a')).toBe(true);
  });

  it('refreshes platform chrome from the stored unread total', async () => {
    mockTotal = 7;

    await refreshUnreadIndicator('account');

    expect(mockSetCount).toHaveBeenCalledWith(7);
  });

  it('publishes one shared count and coalesces conversation transaction bursts', async () => {
    jest.useFakeTimers();
    mockTotal = 3;

    unreadCountService.setActiveAccount('active-account');
    await jest.runAllTimersAsync();

    expect(unreadCountStore.getState()).toEqual({
      accountPubkey: 'active-account',
      count: 3,
      fullCount: 3,
      excludedConversationKey: null,
      indicatorsEnabled: true,
      indicatorsResolved: true,
    });
    expect(mockSetCount).toHaveBeenLastCalledWith(3);

    mockSelect.mockClear();
    mockSetCount.mockClear();
    mockTotal = 8;
    mockDatabaseListener!({ tableName: 'conversations' });
    mockDatabaseListener!({ tableName: 'conversations' });
    mockDatabaseListener!({ tableName: 'conversations' });
    await jest.runAllTimersAsync();

    expect(mockSelect).toHaveBeenCalledTimes(1);
    expect(unreadCountStore.getState().count).toBe(8);
    expect(mockSetCount).toHaveBeenCalledWith(8);
  });

  it('leaves the open conversation out of the published count while present', async () => {
    jest.useFakeTimers();
    mockTotal = 11;
    mockExcluded = 4;
    unreadCountService.setActiveAccount('active-account');
    await jest.runAllTimersAsync();
    mockWhere.mockClear();

    unreadCountService.setActiveConversation({
      accountPubkey: 'active-account',
      conversationKey: 'peer-a',
    });
    await jest.runAllTimersAsync();

    expect(mockWhere).toHaveBeenCalledTimes(1);
    expect(lastSelectBindsParam('peer-a')).toBe(true);
    expect(unreadCountStore.getState()).toMatchObject({
      count: 7,
      fullCount: 11,
      excludedConversationKey: 'peer-a',
    });

    // Re-setting the same conversation does not refresh again.
    unreadCountService.setActiveConversation({
      accountPubkey: 'active-account',
      conversationKey: 'peer-a',
    });
    await jest.runAllTimersAsync();
    expect(mockWhere).toHaveBeenCalledTimes(1);

    // Closing the chat restores the full aggregate.
    unreadCountService.setActiveConversation(null);
    await jest.runAllTimersAsync();
    expect(mockWhere).toHaveBeenCalledTimes(2);
    expect(lastSelectBindsParam('peer-a')).toBe(false);
    expect(unreadCountStore.getState()).toMatchObject({
      count: 11,
      fullCount: 11,
      excludedConversationKey: null,
    });
  });

  it('keeps a cold chat active when its account is configured afterward', async () => {
    jest.useFakeTimers();
    unreadCountService.setActiveConversation({
      accountPubkey: 'cold-account',
      conversationKey: 'peer-a',
    });
    unreadCountService.setActiveAccount('cold-account');
    await jest.runAllTimersAsync();

    expect(unreadCountStore.getState().excludedConversationKey).toBe('peer-a');
    unreadCountService.setActiveAccount('active-account');
    await jest.runAllTimersAsync();
    expect(unreadCountStore.getState().excludedConversationKey).toBeNull();
  });

  it('keeps counting the open conversation while the user is not present', async () => {
    mockShouldNotifyNow = true;
    jest.useFakeTimers();
    unreadCountService.setActiveAccount('active-account');
    await jest.runAllTimersAsync();
    mockWhere.mockClear();

    unreadCountService.setActiveConversation({
      accountPubkey: 'active-account',
      conversationKey: 'peer-a',
    });
    await jest.runAllTimersAsync();

    expect(mockWhere).toHaveBeenCalledTimes(1);
    expect(lastSelectBindsParam('peer-a')).toBe(false);
    expect(unreadCountStore.getState().excludedConversationKey).toBeNull();
  });

  it('clears platform chrome while retaining the internal count when indicators are off', async () => {
    mockTotal = 7;
    await refreshUnreadIndicator('active-account');
    await unreadCountService.setIndicatorsEnabled(false);

    expect(unreadCountStore.getState().count).toBe(7);
    expect(unreadCountStore.getState().indicatorsEnabled).toBe(false);
    expect(mockSetCount).toHaveBeenLastCalledWith(0);
  });
});

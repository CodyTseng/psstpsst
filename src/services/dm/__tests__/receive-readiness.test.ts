import { generateSecretKey, getPublicKey, type Event } from 'nostr-tools';
import type { AppStateStatus } from '@/platform';
import type { Rumor } from '@/db/schema/types';

import { dmService } from '../dm.service';
import { receiveSessionStore, MessagingKeySyncRequiredError } from '../receive-session';
import { resolveMessagingMetadata, type MessagingMetadata } from '../messaging-metadata';
import { loadEncryptionKeypair, hasEncryptionKey } from '../encryption-key.service';
import { relayPool, type SubscribeOpts } from '../../relay/relay-pool';
import { selfEventStream } from '../../self-events/self-event-stream.service';
import {
  getProcessedGiftWrapIds,
  getPendingForwardScan,
  getRelaySyncCursor,
  markGiftWrapProcessed,
  setBackwardUntil,
  setForwardSince,
  setPendingForwardScan,
} from '../sync-store';
import { unwrapGiftWrapForAccount, type GiftWrapUnwrapOutcome } from '../../crypto/nip17-gift-wrap';

const mockProcessedIds = new Set<string>();
let mockAppState: AppStateStatus = 'background';
let mockPlatform = 'android';
const mockAppStateListeners = new Set<(state: AppStateStatus) => void>();
const mockUserReturnedListeners = new Set<() => void>();
function changeAppState(state: AppStateStatus) {
  mockAppState = state;
  for (const listener of [...mockAppStateListeners]) listener(state);
}
function returnToApp() {
  for (const listener of [...mockUserReturnedListeners]) listener();
}

jest.mock('@/db/client', () => ({ db: {} }));
jest.mock('@/lib/platform', () => ({
  get IS_IOS() {
    return mockPlatform === 'ios';
  },
}));
jest.mock('@/platform', () => ({
  platform: {
    appState: {
      currentState: () => mockAppState,
      addChangeListener: (listener: (state: AppStateStatus) => void) => {
        mockAppStateListeners.add(listener);
        return () => mockAppStateListeners.delete(listener);
      },
    },
    notifications: {
      shouldNotifyNow: () => mockAppState !== 'active',
      addUserReturnedListener: (listener: () => void) => {
        mockUserReturnedListeners.add(listener);
        return () => mockUserReturnedListeners.delete(listener);
      },
    },
  },
}));
jest.mock('../../account/account.service', () => ({
  buildSigner: async () => ({ signEvent: jest.fn() }),
}));
jest.mock('../../files/media-index.service', () => ({}));
jest.mock('../../files/file-attachment.service', () => ({}));
jest.mock('../../conversation/message-tail-cache', () => ({}));
jest.mock('../../relay/relay-list.service', () => ({
  ownKeyTransferRelays: async () => [],
  loadAccountDmRelays: async () => ['ws://192.168.1.10:7777/'],
  loadLocalWriteRelays: async () => ['ws://192.168.1.11:7777/'],
}));
jest.mock('../../relay/relay-router', () => ({}));
jest.mock('../../relay/relay-pool', () => ({
  relayPool: {
    subscribe: jest.fn(),
    query: jest.fn(),
    destroy: jest.fn(),
    hasHealthySubscription: jest.fn(() => false),
  },
}));
jest.mock('../../self-events/self-event-stream.service', () => ({
  selfEventStream: {
    configure: jest.fn(),
    start: jest.fn(),
    destroy: jest.fn(),
    isHealthy: jest.fn(() => true),
  },
}));
jest.mock('../encryption-key-watcher', () => ({
  encryptionKeyWatcher: {
    init: jest.fn(),
    destroy: jest.fn(),
  },
}));
jest.mock('../observed-peer-key.service', () => ({
  observedPeerKeyService: { rememberVerifiedSealKey: jest.fn() },
}));
jest.mock('../block.service', () => ({ loadBlockedIntoCache: jest.fn(), isBlocked: () => false }));
jest.mock('../sync-store', () => ({
  configureSyncRelays: jest.fn(),
  getRelaySyncCursor: jest.fn(),
  isGiftWrapProcessed: async (id: string) => mockProcessedIds.has(id),
  getPendingForwardScan: jest.fn(),
  setPendingForwardScan: jest.fn(),
  peekSyncCursor: jest.fn(() => undefined),
  getProcessedGiftWrapIds: jest.fn(
    async (ids: string[]) => new Set(ids.filter((id) => mockProcessedIds.has(id))),
  ),
  markGiftWrapProcessed: jest.fn(async (id: string) => {
    mockProcessedIds.add(id);
  }),
  setForwardSince: jest.fn(),
  setBackwardUntil: jest.fn(),
}));
jest.mock('../encryption-key.service', () => ({
  loadEncryptionKeypair: jest.fn(),
  hasEncryptionKey: jest.fn(async () => false),
  getEncryptionPubkeyFromEvent: (event: Event) => event.tags.find((tag) => tag[0] === 'n')?.[1],
}));
jest.mock('../messaging-metadata', () => ({
  ...jest.requireActual('../messaging-metadata'),
  resolveMessagingMetadata: jest.fn(),
}));
jest.mock('../../crypto/nip17-gift-wrap', () => ({
  ...jest.requireActual('../../crypto/nip17-gift-wrap'),
  unwrapGiftWrapForAccount: jest.fn(),
}));

const self = 'a'.repeat(64);
const oldKey = getPublicKey(generateSecretKey());
const newKey = getPublicKey(generateSecretKey());
const unsubscribe = jest.fn();
const resolveMetadata = jest.mocked(resolveMessagingMetadata);
function announcement(pubkey: string, time = 10): Event {
  return {
    kind: 10044,
    pubkey: self,
    id: String(time),
    created_at: time,
    tags: [['n', pubkey]],
    content: '',
    sig: '',
  };
}
function metadata(pubkey = oldKey): MessagingMetadata {
  return {
    accountPubkey: self,
    dmRelays: ['wss://fresh.example'],
    announcementRelays: [],
    announcement: announcement(pubkey),
  };
}
const options = { accountPubkey: self, dmRelays: ['wss://stale.example'] };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function flush() {
  for (let i = 0; i < 30; i++) await Promise.resolve();
}
function live(): SubscribeOpts {
  return jest.mocked(relayPool.subscribe).mock.calls.at(-1)![0];
}
function rotate(event = announcement(newKey, 20)) {
  jest.mocked(selfEventStream.configure).mock.calls.at(-1)![0].handlers.onKeyAnnouncement(event);
}

beforeEach(() => {
  dmService.destroy();
  mockAppState = 'background';
  mockPlatform = 'android';
  receiveSessionStore.setState({ status: 'stopped', accountPubkey: null }, true);
  jest.clearAllMocks();
  jest.mocked(hasEncryptionKey).mockResolvedValue(false);
  mockProcessedIds.clear();
  mockUserReturnedListeners.clear();
  jest.mocked(relayPool.hasHealthySubscription).mockReturnValue(false);
  jest.mocked(selfEventStream.isHealthy).mockReturnValue(true);
  resolveMetadata.mockResolvedValue(metadata());
  jest.mocked(loadEncryptionKeypair).mockResolvedValue({
    pubkey: oldKey,
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 1,
  });
  jest.mocked(relayPool.subscribe).mockImplementation((opts) => {
    for (const url of opts.relays) opts.onRelayEose?.(url);
    return unsubscribe;
  });
  jest.mocked(relayPool.query).mockImplementation(async (opts) => {
    opts.onComplete?.({
      eosed: true,
      status: 'complete',
      relays: opts.relays.map((url) => ({
        url,
        status: 'eose',
        received: 0,
      })),
    });
    return [];
  });
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: null, backwardUntil: 0 });
  jest.mocked(getPendingForwardScan).mockResolvedValue(null);
  jest.mocked(unwrapGiftWrapForAccount).mockResolvedValue({ status: 'failed' });
});
afterEach(() => dmService.destroy());

it('opens no message intake before metadata resolves, then uses fresh relays', async () => {
  const pending = deferred<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  const starting = dmService.init(options);
  await flush();
  expect(relayPool.subscribe).not.toHaveBeenCalled();
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  pending.resolve(metadata());
  await starting;
  expect(live().relays).toEqual(['wss://fresh.example']);
  expect(live().filters).toEqual([{ kinds: [1059], '#p': [self], limit: 0 }]);
});

it('rebuilds ready intake from local routing without waiting for remote metadata', async () => {
  await dmService.init(options);
  expect(receiveSessionStore.getState().status).toBe('ready');
  resolveMetadata.mockClear();
  dmService.refreshRelayConfiguration(self);
  await flush();
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(live().relays).toEqual(['ws://192.168.1.10:7777/']);
  expect(selfEventStream.start).toHaveBeenLastCalledWith(['ws://192.168.1.11:7777/']);
});

it('rebuilds after a committed remote relay change without querying metadata again', async () => {
  await dmService.init(options);
  const config = jest.mocked(selfEventStream.configure).mock.calls.at(-1)![0];
  config.handlers.onOwnRelayListsChanged();
  await flush();
  expect(resolveMetadata).toHaveBeenCalledTimes(1);
  expect(live().relays).toEqual(['ws://192.168.1.10:7777/']);
});

it('applies saved routing after an in-progress initialization reaches ready', async () => {
  const pending = deferred<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  const starting = dmService.init(options);
  await flush();

  dmService.refreshRelayConfiguration(self);
  expect(relayPool.subscribe).not.toHaveBeenCalled();
  pending.resolve(metadata());
  await starting;
  await flush();
  expect(resolveMetadata).toHaveBeenCalledTimes(1);
  expect(live().relays).toEqual(['ws://192.168.1.10:7777/']);
  expect(selfEventStream.start).toHaveBeenLastCalledWith(['ws://192.168.1.11:7777/']);
});

it('waits for live effective EOSE before anchoring history to avoid a subscription startup gap', async () => {
  mockAppState = 'active';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  jest.mocked(relayPool.subscribe).mockImplementation(() => unsubscribe);
  try {
    await dmService.init(options);
    await flush();
    expect(getRelaySyncCursor).not.toHaveBeenCalled();
    clock.mockReturnValue(2_000_000);
    live().onRelayEose?.('wss://fresh.example');
    await flush();
    expect(setForwardSince).toHaveBeenCalledWith(self, 'wss://fresh.example', 2000);
  } finally {
    clock.mockRestore();
  }
});

it('recovers stored reconnect messages while backgrounded and delivers them without advancing history', async () => {
  await dmService.init(options);
  expect(relayPool.query).not.toHaveBeenCalled();
  const now = Math.floor(Date.now() / 1000);
  const wrap = {
    id: 'reconnect-wrap',
    created_at: now - 24 * 3600,
    kind: 1059,
    tags: [['p', self]],
  } as Event;
  const rumor = {
    id: 'reconnect-rumor',
    pubkey: self,
    created_at: now - 60,
    kind: 14,
    content: 'missed while offline',
    tags: [['p', self]],
  } as Rumor;
  jest.mocked(unwrapGiftWrapForAccount).mockResolvedValue({
    status: 'decrypted',
    value: { giftWrap: wrap, seal: wrap, rumor, senderEncryptionPubkey: oldKey },
  });
  const receiver = dmService as unknown as { storeRumor: (...args: unknown[]) => Promise<boolean> };
  const store = jest.spyOn(receiver, 'storeRumor').mockResolvedValue(true);
  const onNewMessage = jest.fn();
  const stop = dmService.addListener({ onNewMessage });
  jest.mocked(relayPool.query).mockImplementation(async (opts) => {
    const page = opts.filter!.until! >= wrap.created_at ? [wrap] : [];
    for (const event of page) opts.onReceived?.(opts.relays[0], event.id);
    opts.onComplete?.({
      eosed: true,
      status: 'complete',
      relays: [{ url: opts.relays[0], status: 'eose', received: page.length }],
    });
    return page;
  });
  try {
    live().onRelayEose?.('wss://fresh.example');
    await flush();
    await flush();
    expect(jest.mocked(relayPool.query).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        label: 'dm.reconnect-recovery',
        relays: ['wss://fresh.example'],
        filter: expect.objectContaining({ since: now - 49 * 3600 }),
      }),
    );
    expect(store.mock.calls[0]?.slice(0, 3)).toEqual([rumor, self, ['wss://fresh.example']]);
    expect(store.mock.calls[0]?.[4]).toEqual({
      intake: 'recovery',
      isCurrent: expect.any(Function),
    });
    expect(onNewMessage).toHaveBeenCalledTimes(1);
    expect(onNewMessage).toHaveBeenCalledWith(rumor);
    expect(markGiftWrapProcessed).toHaveBeenCalledWith(wrap.id, self);
    expect(getRelaySyncCursor).not.toHaveBeenCalled();
    expect(setForwardSince).not.toHaveBeenCalled();
    expect(setBackwardUntil).not.toHaveBeenCalled();
    expect(setPendingForwardScan).not.toHaveBeenCalled();
  } finally {
    stop();
    store.mockRestore();
  }
});

it('coalesces reconnects during paging into one task and checks the latest reconnect before finishing', async () => {
  await dmService.init(options);
  const pending = deferred<Event[]>();
  jest.mocked(relayPool.query).mockImplementationOnce(async (opts) => {
    const events = await pending.promise;
    opts.onComplete?.({
      eosed: true,
      status: 'complete',
      relays: [{ url: opts.relays[0], status: 'eose', received: 0 }],
    });
    return events;
  });
  live().onRelayEose?.('wss://fresh.example');
  await flush();
  for (let i = 0; i < 5; i++) live().onRelayEose?.('wss://fresh.example');
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(1);
  pending.resolve([]);
  await flush();
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(2);
  live().onRelayEose?.('wss://fresh.example');
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(3);
  expect(setForwardSince).not.toHaveBeenCalled();
  expect(setBackwardUntil).not.toHaveBeenCalled();
  expect(setPendingForwardScan).not.toHaveBeenCalled();
});

it('recovers each reconnected relay independently', async () => {
  const relays = ['wss://first.example', 'wss://second.example'];
  resolveMetadata.mockResolvedValue({ ...metadata(), dmRelays: relays });
  await dmService.init(options);
  live().onRelayEose?.(relays[0]);
  live().onRelayEose?.(relays[1]);
  await flush();
  expect(jest.mocked(relayPool.query).mock.calls.map(([opts]) => opts.relays)).toEqual([
    [relays[0]],
    [relays[1]],
  ]);
  expect(setForwardSince).not.toHaveBeenCalled();
});

it.each(['destroy', 'key-change'])('cancels pending reconnect recovery on %s', async (action) => {
  await dmService.init(options);
  const pending = deferred<Event[]>();
  jest.mocked(relayPool.query).mockReturnValueOnce(pending.promise);
  live().onRelayEose?.('wss://fresh.example');
  await flush();
  const signal = jest.mocked(relayPool.query).mock.calls[0][0].abort!;
  if (action === 'destroy') dmService.destroy();
  else rotate();
  expect(signal.aborted).toBe(true);
  pending.resolve([
    {
      id: 'stale-reconnect-wrap',
      created_at: Math.floor(Date.now() / 1000),
      kind: 1059,
      tags: [['p', self]],
    } as Event,
  ]);
  await flush();
  expect(unwrapGiftWrapForAccount).not.toHaveBeenCalled();
  expect(setForwardSince).not.toHaveBeenCalled();
  expect(setBackwardUntil).not.toHaveBeenCalled();
  expect(setPendingForwardScan).not.toHaveBeenCalled();
});

it.each(['android', 'electron'])(
  'skips foreground recovery just under 15 minutes on %s without moving its watermark',
  async (platformName) => {
    mockPlatform = platformName;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    try {
      jest
        .mocked(getRelaySyncCursor)
        .mockResolvedValue({ forwardSince: 1_000_000 - 899, backwardUntil: 0 });
      await dmService.init(options);
      changeAppState('active');
      await flush();
      expect(getRelaySyncCursor).toHaveBeenCalled();
      expect(relayPool.query).not.toHaveBeenCalled();
      expect(setForwardSince).not.toHaveBeenCalled();
      expect(setPendingForwardScan).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  },
);

it('scans on iOS foreground entry even when its watermark is recent', async () => {
  mockPlatform = 'ios';
  const now = Math.floor(Date.now() / 1000);
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: now - 30, backwardUntil: 0 });
  await dmService.init(options);
  changeAppState('active');
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(1);
  expect(setForwardSince).toHaveBeenCalled();
});

it('scans a recent watermark on cold initialization instead of applying the foreground throttle', async () => {
  mockAppState = 'active';
  const now = Math.floor(Date.now() / 1000);
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: now - 30, backwardUntil: 0 });
  await dmService.init(options);
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(1);
  expect(setForwardSince).toHaveBeenCalled();
});

it.each([900, 901, -30])(
  'scans on foreground entry when the watermark age is %i seconds',
  async (age) => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
    try {
      jest
        .mocked(getRelaySyncCursor)
        .mockResolvedValue({ forwardSince: 1_000_000 - age, backwardUntil: 0 });
      await dmService.init(options);
      changeAppState('active');
      await flush();
      expect(relayPool.query).toHaveBeenCalledTimes(1);
    } finally {
      clock.mockRestore();
    }
  },
);

it('resumes a pending forward window despite a recent foreground watermark', async () => {
  const now = Math.floor(Date.now() / 1000);
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: now - 30, backwardUntil: 0 });
  jest
    .mocked(getPendingForwardScan)
    .mockResolvedValue({ through: now, floor: now - 49 * 3600, nextUntil: now - 60 });
  await dmService.init(options);
  changeAppState('active');
  await flush();
  expect(jest.mocked(relayPool.query).mock.calls[0]?.[0].filter?.until).toBe(now - 60);
  expect(setForwardSince).toHaveBeenCalled();
});

it('continues unfinished deep history without rescanning a recent foreground window', async () => {
  const now = Math.floor(Date.now() / 1000);
  jest
    .mocked(getRelaySyncCursor)
    .mockResolvedValue({ forwardSince: now - 30, backwardUntil: 1000 });
  await dmService.init(options);
  changeAppState('active');
  await flush();
  expect(jest.mocked(relayPool.query).mock.calls.map(([opts]) => opts.filter?.until)).toEqual([
    1000,
  ]);
  expect(setBackwardUntil).toHaveBeenCalledWith(self, 'wss://fresh.example', 0);
  expect(setForwardSince).not.toHaveBeenCalled();
});

it('waits for the missing key and only opens intake after a new init with that key', async () => {
  resolveMetadata.mockResolvedValue(metadata(newKey));
  await expect(dmService.init(options)).rejects.toThrow('must be synchronized');
  expect(relayPool.subscribe).not.toHaveBeenCalled();
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  jest.mocked(loadEncryptionKeypair).mockResolvedValue({
    pubkey: newKey,
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 2,
  });
  await dmService.init(options);
  expect(live().relays).toEqual(['wss://fresh.example']);
});

it('checks historical membership without loading a key list and keeps the current key for sending', async () => {
  jest
    .mocked(loadEncryptionKeypair)
    .mockResolvedValue({ pubkey: newKey, key: { account: self, role: 'messaging' }, createdAt: 2 });
  jest.mocked(hasEncryptionKey).mockResolvedValue(true);
  await dmService.init(options);
  expect(hasEncryptionKey).toHaveBeenCalledWith(self, oldKey);
  expect(receiveSessionStore.getState().status).toBe('ready');
});

it('does not issue a membership query when the announcement matches the current key', async () => {
  await dmService.init(options);
  expect(hasEncryptionKey).not.toHaveBeenCalled();
});

it('does not reopen intake after a historical membership query outlives its session', async () => {
  const pending = deferred<boolean>();
  jest
    .mocked(loadEncryptionKeypair)
    .mockResolvedValue({ pubkey: newKey, key: { account: self, role: 'messaging' }, createdAt: 2 });
  jest.mocked(hasEncryptionKey).mockReturnValueOnce(pending.promise);
  const starting = dmService.init(options);
  await flush();
  expect(hasEncryptionKey).toHaveBeenCalledTimes(1);
  dmService.destroy();
  pending.resolve(true);
  await expect(starting).rejects.toThrow('cancelled');
  expect(relayPool.subscribe).not.toHaveBeenCalled();
  expect(receiveSessionStore.getState().status).toBe('stopped');
});

it('keeps intake closed when metadata lookup fails', async () => {
  resolveMetadata.mockRejectedValue(new Error('incomplete'));
  await expect(dmService.init(options)).rejects.toThrow('incomplete');
  expect(relayPool.subscribe).not.toHaveBeenCalled();
});

it('invalidates an initialization that is still awaiting metadata', async () => {
  const pending = deferred<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  const starting = dmService.init(options);
  dmService.destroy();
  pending.resolve(metadata());
  await expect(starting).rejects.toThrow('cancelled');
  expect(relayPool.subscribe).not.toHaveBeenCalled();
});

it('stops immediately on an unknown key, even if its timestamp predates this launch', async () => {
  await dmService.init(options);
  rotate();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  expect(dmService.getAccountPubkey()).toBeNull();
  live().onEvent({ id: 'late', tags: [['p', self]], kind: 1059 } as Event, 'wss://fresh.example');
  await flush();
  expect(unwrapGiftWrapForAccount).not.toHaveBeenCalled();
});

it('ignores a non-point without suppressing a valid rotation delivered later', async () => {
  await dmService.init(options);
  dmService.handleEncryptionKeyAnnouncement(announcement('0'.repeat(64), 30));
  expect(receiveSessionStore.getState().status).toBe('ready');
  dmService.handleEncryptionKeyAnnouncement(announcement(newKey, 20));
  expect(receiveSessionStore.getState().status).toBe('key-required');
});

it('does not pause on an older announcement replay', async () => {
  await dmService.init(options);
  rotate(announcement(newKey, 5));
  expect(unsubscribe).not.toHaveBeenCalled();
});

it('does not mark an in-flight failed decryption processed after rotation', async () => {
  await dmService.init(options);
  const decrypting = deferred<GiftWrapUnwrapOutcome>();
  jest.mocked(unwrapGiftWrapForAccount).mockReturnValueOnce(decrypting.promise);
  live().onEvent(
    { id: 'in-flight', tags: [['p', self]], kind: 1059 } as Event,
    'wss://fresh.example',
  );
  await flush();
  expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(1);
  rotate();
  decrypting.resolve({ status: 'failed' });
  await flush();
  expect(markGiftWrapProcessed).not.toHaveBeenCalled();
});

it('cancels pending backfill without advancing its cursor', async () => {
  mockAppState = 'active';
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
  const queried = deferred<Event[]>();
  jest.mocked(relayPool.query).mockReturnValueOnce(queried.promise);
  await dmService.init(options);
  await flush();
  const queryOptions = jest.mocked(relayPool.query).mock.calls[0][0];
  rotate();
  expect(queryOptions.abort?.aborted).toBe(true);
  queried.resolve([]);
  await flush();
  expect(setForwardSince).not.toHaveBeenCalled();
});

it('checks an already-processed backfill page in one batch', async () => {
  mockAppState = 'active';
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
  const page = [
    { id: 'seen-1', tags: [['p', self]], kind: 1059, created_at: 3 },
    { id: 'seen-2', tags: [['p', self]], kind: 1059, created_at: 2 },
  ] as Event[];
  mockProcessedIds.add('seen-1');
  mockProcessedIds.add('seen-2');
  jest.mocked(relayPool.query).mockResolvedValueOnce(page);

  await dmService.init(options);
  await flush();

  expect(getProcessedGiftWrapIds).toHaveBeenCalledWith(['seen-1', 'seen-2']);
  expect(unwrapGiftWrapForAccount).not.toHaveBeenCalled();
});

it('does not let a cold notification poll pull messages with a missing key', async () => {
  resolveMetadata.mockResolvedValue(metadata(newKey));
  await expect(dmService.pollForNotifications(self)).rejects.toBeInstanceOf(
    MessagingKeySyncRequiredError,
  );
  expect(receiveSessionStore.getState()).toEqual({
    status: 'key-required',
    accountPubkey: self,
    encryptionPubkey: newKey,
  });
  expect(relayPool.query).not.toHaveBeenCalled();
  expect(dmService.getAccountPubkey()).toBeNull();
});

it.each([24, 48])(
  'backfills a new wrap backdated %i hours before the previous cutoff after a long offline gap',
  async (hours) => {
    mockAppState = 'active';
    const previousCutoff = 400_000;
    const cutoff = previousCutoff + 4 * 24 * 60 * 60;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(cutoff * 1000);
    const completed = deferred<void>();
    const missing = {
      id: 'backdated-wrap',
      tags: [['p', self]],
      kind: 1059,
      created_at: previousCutoff - hours * 60 * 60,
    } as Event;
    const seen = {
      id: 'seen-boundary',
      tags: [['p', self]],
      kind: 1059,
      created_at: previousCutoff,
    } as Event;
    mockProcessedIds.add(seen.id);
    jest
      .mocked(getRelaySyncCursor)
      .mockResolvedValue({ forwardSince: previousCutoff, backwardUntil: 0 });
    jest.mocked(setForwardSince).mockImplementationOnce(async () => {
      completed.resolve();
    });
    jest.mocked(relayPool.query).mockImplementation(async (opts) => {
      const events = [seen, missing]
        .filter((event) => event.created_at <= opts.filter!.until!)
        .slice(0, 1);
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: opts.relays.map((url) => ({
          url,
          status: 'eose',
          received: events.length,
        })),
      });
      return events;
    });
    try {
      await dmService.init(options);
      await completed.promise;
      expect(jest.mocked(unwrapGiftWrapForAccount).mock.calls[0]?.[0]).toEqual(missing);
      expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(1);
      expect(setForwardSince).toHaveBeenCalledWith(self, 'wss://fresh.example', cutoff);
      expect(setBackwardUntil).not.toHaveBeenCalled();
    } finally {
      clock.mockRestore();
    }
  },
);

it('a background poll leaves the live account and subscriptions intact', async () => {
  await dmService.init(options);
  jest.mocked(selfEventStream.destroy).mockClear();
  await dmService.pollForNotifications(self);
  expect(dmService.getAccountPubkey()).toBe(self);
  expect(selfEventStream.destroy).not.toHaveBeenCalled();
  expect(unsubscribe).not.toHaveBeenCalled();
});

it('pages recent notification messages without reading or advancing history cursors', async () => {
  const now = Math.floor(Date.now() / 1000);
  const events = Array.from(
    { length: 450 },
    (_, i) =>
      ({
        id: `poll-${i}`,
        tags: [['p', self]],
        kind: 1059,
        created_at: now - i,
      }) as Event,
  );
  jest.mocked(relayPool.query).mockImplementation(async (opts) => {
    const page = events
      .filter((event) => event.created_at <= opts.filter!.until!)
      .slice(0, opts.filter!.limit!);
    opts.onComplete?.({
      eosed: true,
      status: 'complete',
      relays: [{ url: opts.relays[0], status: 'eose', received: page.length }],
    });
    return page;
  });
  await dmService.pollForNotifications(self);
  expect(markGiftWrapProcessed).not.toHaveBeenCalled();
  expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(450);
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  expect(setForwardSince).not.toHaveBeenCalled();
  expect(setBackwardUntil).not.toHaveBeenCalled();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it('watches key rotation during a cold poll and discards the outstanding message page', async () => {
  const pending = deferred<Event[]>();
  jest.mocked(relayPool.query).mockReturnValueOnce(pending.promise);
  const polling = dmService.pollForNotifications(self);
  await flush();
  expect(live().label).toBe('dm.notification-key-watch');
  expect(live().filter).toEqual({ kinds: [10044], authors: [self], limit: 1 });
  live().onEvent(announcement(newKey, 20), 'wss://fresh.example');
  expect(jest.mocked(relayPool.query).mock.calls[0][0].abort?.aborted).toBe(true);
  pending.resolve([{ id: 'stale', tags: [['p', self]], kind: 1059 } as Event]);
  await expect(polling).rejects.toBeInstanceOf(MessagingKeySyncRequiredError);
  expect(markGiftWrapProcessed).not.toHaveBeenCalled();
  expect(receiveSessionStore.getState().status).toBe('key-required');
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it('ignores an old or same-key announcement during a cold poll', async () => {
  const pending = deferred<Event[]>();
  jest.mocked(relayPool.query).mockReturnValueOnce(pending.promise);
  const polling = dmService.pollForNotifications(self);
  await flush();
  live().onEvent(announcement(newKey, 9), 'wss://fresh.example');
  live().onEvent(announcement(oldKey, 20), 'wss://fresh.example');
  expect(jest.mocked(relayPool.query).mock.calls[0][0].abort?.aborted).toBe(false);
  pending.resolve([]);
  await polling;
  expect(receiveSessionStore.getState().status).toBe('stopped');
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it('keeps failed decryption retryable after receiving a new key', async () => {
  const event = { id: 'undecryptable-wrap', tags: [['p', self]], kind: 1059 } as Event;
  await dmService.init(options);
  live().onEvent(event, 'wss://fresh.example');
  await flush();
  expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(1);
  expect(markGiftWrapProcessed).not.toHaveBeenCalled();

  rotate();
  resolveMetadata.mockResolvedValue(metadata(newKey));
  jest.mocked(loadEncryptionKeypair).mockResolvedValue({
    pubkey: newKey,
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 2,
  });
  await dmService.init(options);
  live().onEvent(event, 'wss://fresh.example');
  await flush();
  expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(2);
  expect(markGiftWrapProcessed).not.toHaveBeenCalled();
});

it('reports key sync when an announcement races the opening of self-event subscriptions', async () => {
  jest.mocked(selfEventStream.start).mockImplementationOnce(async () => {
    rotate();
  });
  await expect(dmService.init(options)).rejects.toThrow('must be synchronized');
  expect(relayPool.subscribe).not.toHaveBeenCalled();
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
});

it('cancels a cold poll query when a new session takes over', async () => {
  const pending = deferred<Event[]>();
  jest.mocked(relayPool.query).mockReturnValueOnce(pending.promise);
  const polling = dmService.pollForNotifications(self);
  await flush();
  const queryOptions = jest.mocked(relayPool.query).mock.calls[0][0];
  dmService.destroy();
  expect(queryOptions.abort?.aborted).toBe(true);
  pending.resolve([{ id: 'late-poll', tags: [['p', self]], kind: 1059 } as Event]);
  expect(await polling).toEqual([]);
  expect(unwrapGiftWrapForAccount).not.toHaveBeenCalled();
});

it('marks an authenticated seal without an n tag processed without storing a message', async () => {
  await dmService.init(options);
  jest.mocked(unwrapGiftWrapForAccount).mockResolvedValueOnce({
    status: 'unsupported',
    reason: 'missing-encryption-key-tag',
  });
  live().onEvent(
    { id: 'ordinary-nip17', tags: [['p', self]], kind: 1059 } as Event,
    'wss://fresh.example',
  );
  await flush();
  expect(markGiftWrapProcessed).toHaveBeenCalledWith('ordinary-nip17', self);
});

it('does not persist an unsupported result from a receiver invalidated by rotation', async () => {
  await dmService.init(options);
  const decrypting = deferred<GiftWrapUnwrapOutcome>();
  jest.mocked(unwrapGiftWrapForAccount).mockReturnValueOnce(decrypting.promise);
  live().onEvent(
    { id: 'stale-ordinary', tags: [['p', self]], kind: 1059 } as Event,
    'wss://fresh.example',
  );
  await flush();
  rotate();
  decrypting.resolve({ status: 'unsupported', reason: 'missing-encryption-key-tag' });
  await flush();
  expect(markGiftWrapProcessed).not.toHaveBeenCalled();
});

it('skips recovery polling while live intake is healthy, including after reconnection', async () => {
  mockAppState = 'active';
  await dmService.init(options);
  await flush();
  jest.mocked(relayPool.hasHealthySubscription).mockReturnValue(true);
  resolveMetadata.mockClear();
  jest.mocked(relayPool.query).mockClear();
  await dmService.pollForNotifications(self);
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(relayPool.query).not.toHaveBeenCalled();

  live().onStatusChange?.('connected');
  live().onStatusChange?.('degraded');
  live().onStatusChange?.('connected');
  await dmService.pollForNotifications(self);
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(relayPool.query).not.toHaveBeenCalled();

  jest.mocked(relayPool.hasHealthySubscription).mockReturnValue(false);
  live().onStatusChange?.('connecting');
  await dmService.pollForNotifications(self);
  expect(resolveMetadata).toHaveBeenCalledTimes(1);
  expect(relayPool.query).toHaveBeenCalledTimes(1);
});

it('skips recovery polling with healthy live intake while history is still draining', async () => {
  mockAppState = 'active';
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
  const backfill = deferred<Event[]>();
  jest.mocked(relayPool.query).mockReturnValueOnce(backfill.promise);
  await dmService.init(options);
  await flush();
  jest.mocked(relayPool.hasHealthySubscription).mockReturnValue(true);
  resolveMetadata.mockClear();
  await dmService.pollForNotifications(self);
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(jest.mocked(relayPool.query).mock.calls.map(([opts]) => opts.label)).toEqual([
    'dm.backfill',
  ]);
  dmService.destroy();
  backfill.resolve([]);
  await flush();
});

it('skips recovery polling with healthy live intake even when self-event watchers are unhealthy', async () => {
  mockAppState = 'active';
  await dmService.init(options);
  await flush();
  jest.mocked(relayPool.hasHealthySubscription).mockReturnValue(true);
  jest.mocked(selfEventStream.isHealthy).mockReturnValue(false);
  resolveMetadata.mockClear();
  jest.mocked(relayPool.query).mockClear();
  await dmService.pollForNotifications(self);
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(relayPool.query).not.toHaveBeenCalled();
});

it('opens background live intake and polls without starting history, then starts on foreground entry', async () => {
  await dmService.init(options);
  await flush();
  expect(relayPool.subscribe).toHaveBeenCalled();
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  await dmService.pollForNotifications(self);
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  expect(jest.mocked(relayPool.query).mock.calls.map(([opts]) => opts.label)).toEqual([
    'dm.notification-poll',
  ]);
  changeAppState('active');
  await flush();
  expect(getRelaySyncCursor).toHaveBeenCalledTimes(1);
  changeAppState('active');
  await flush();
  expect(getRelaySyncCursor).toHaveBeenCalledTimes(1);
});

it('marks the open conversation read when the app returns to the foreground', async () => {
  await dmService.init(options);
  const markConversationAsRead = jest
    .spyOn(dmService, 'markConversationAsRead')
    .mockResolvedValue(undefined);
  dmService.setActiveConversation(self, 'conversation-a');

  returnToApp();

  expect(markConversationAsRead).toHaveBeenCalledTimes(1);
  expect(markConversationAsRead).toHaveBeenCalledWith(self, 'conversation-a');

  dmService.clearActiveConversation();
  returnToApp();
  expect(markConversationAsRead).toHaveBeenCalledTimes(1);
});

it('defers history if initialization finishes after the user backgrounds the app', async () => {
  mockAppState = 'active';
  const pending = deferred<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  const starting = dmService.init(options);
  changeAppState('background');
  pending.resolve(metadata());
  await starting;
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  changeAppState('active');
  await flush();
  expect(getRelaySyncCursor).toHaveBeenCalledTimes(1);
});

it('lets a foreground history pass continue paging after backgrounding', async () => {
  mockAppState = 'active';
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
  const page = deferred<Event[]>();
  jest
    .mocked(relayPool.query)
    .mockImplementationOnce(async (opts) => {
      const events = await page.promise;
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: opts.relays.map((url) => ({ url, status: 'eose', received: events.length })),
      });
      return events;
    })
    .mockImplementationOnce(async (opts) => {
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: opts.relays.map((url) => ({ url, status: 'eose', received: 0 })),
      });
      return [];
    });
  await dmService.init(options);
  await flush();
  const first = jest.mocked(relayPool.query).mock.calls[0][0];
  const cutoff = first.filter!.until!;
  changeAppState('background');
  expect(first.abort?.aborted).toBe(false);
  page.resolve([
    { id: 'history-page', tags: [['p', self]], kind: 1059, created_at: cutoff - 10 } as Event,
  ]);
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(2);
  expect(jest.mocked(relayPool.query).mock.calls[1][0].filter?.until).toBe(cutoff - 10);
  expect(setForwardSince).toHaveBeenCalledWith(self, 'wss://fresh.example', cutoff);
});

it('does not overlap history passes and uses the latest foreground cutoff on the next pass', async () => {
  mockAppState = 'active';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  try {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
    const page = deferred<Event[]>();
    jest.mocked(relayPool.query).mockReturnValueOnce(page.promise);
    await dmService.init(options);
    await flush();
    changeAppState('background');
    changeAppState('active');
    await flush();
    expect(getRelaySyncCursor).toHaveBeenCalledTimes(1);
    expect(relayPool.query).toHaveBeenCalledTimes(1);
    page.resolve([]);
    await flush();
    clock.mockReturnValue(5_000_000);
    changeAppState('background');
    changeAppState('active');
    await flush();
    expect(getRelaySyncCursor).toHaveBeenCalledTimes(2);
    expect(jest.mocked(relayPool.query).mock.calls[1][0].filter?.until).toBe(5_000);
  } finally {
    clock.mockRestore();
  }
});

it('removes user-return listeners when a receive session ends', async () => {
  await dmService.init(options);
  expect(mockAppStateListeners.size).toBe(1);
  expect(mockUserReturnedListeners.size).toBe(1);
  const staleListener = [...mockAppStateListeners][0];
  const staleUserReturnedListener = [...mockUserReturnedListeners][0];
  dmService.destroy();
  expect(mockAppStateListeners.size).toBe(0);
  expect(mockUserReturnedListeners.size).toBe(0);
  changeAppState('active');
  staleListener('active');
  staleUserReturnedListener();
  await flush();
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
});

it('invalidates the service-owned receive state and all relay work on a key change', async () => {
  await dmService.init(options);
  expect(receiveSessionStore.getState()).toEqual({ status: 'ready', accountPubkey: self });
  rotate();
  expect(receiveSessionStore.getState()).toEqual({
    status: 'key-required',
    accountPubkey: self,
    encryptionPubkey: newKey,
  });
  expect(relayPool.destroy).toHaveBeenCalledTimes(1);
  expect(selfEventStream.destroy).toHaveBeenCalled();
  dmService.destroy();
  resolveMetadata.mockClear();
  await expect(dmService.pollForNotifications(self)).rejects.toBeInstanceOf(
    MessagingKeySyncRequiredError,
  );
  expect(resolveMetadata).not.toHaveBeenCalled();

  resolveMetadata.mockResolvedValue(metadata(newKey));
  jest.mocked(loadEncryptionKeypair).mockResolvedValue({
    pubkey: newKey,
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 2,
  });
  await dmService.init(options);
  expect(receiveSessionStore.getState()).toEqual({ status: 'ready', accountPubkey: self });
});

it('ignores a newer announcement that republishes the same active key', async () => {
  await dmService.init(options);
  rotate(announcement(oldKey, 30));
  expect(receiveSessionStore.getState().status).toBe('ready');
  expect(relayPool.destroy).not.toHaveBeenCalled();
});

it('stops an actual remote key change even when that key is retained locally', async () => {
  jest.mocked(hasEncryptionKey).mockResolvedValue(true);
  jest.mocked(loadEncryptionKeypair).mockResolvedValue({
    pubkey: oldKey,
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 2,
  });
  await dmService.init(options);
  rotate();
  expect(receiveSessionStore.getState().status).toBe('key-required');
  expect(relayPool.destroy).toHaveBeenCalledTimes(1);
});

it('invalidates the live session if a recovery poll discovers a changed announcement', async () => {
  await dmService.init(options);
  resolveMetadata.mockResolvedValue({
    ...metadata(newKey),
    announcement: announcement(newKey, 20),
  });
  await expect(dmService.pollForNotifications(self)).rejects.toBeInstanceOf(
    MessagingKeySyncRequiredError,
  );
  expect(receiveSessionStore.getState().status).toBe('key-required');
  expect(relayPool.query).not.toHaveBeenCalled();
});

it('starts a fresh local identity from supplied metadata without a lookup or initial history, then syncs on foreground re-entry', async () => {
  changeAppState('active');
  await dmService.init({ ...options, metadata: metadata(), skipInitialHistory: true });
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(getRelaySyncCursor).not.toHaveBeenCalled();
  expect(relayPool.subscribe).toHaveBeenCalled();
  expect(receiveSessionStore.getState().status).toBe('ready');
  changeAppState('background');
  changeAppState('active');
  await flush();
  expect(getRelaySyncCursor).toHaveBeenCalledTimes(1);
});

it('runs relay tasks independently and never overlaps a pending task on foreground re-entry', async () => {
  mockAppState = 'active';
  const slow = 'wss://slow.example';
  const fast = 'wss://fast.example';
  resolveMetadata.mockResolvedValue({ ...metadata(), dmRelays: [slow, fast] });
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
  const pending = deferred<Event[]>();
  jest.mocked(relayPool.query).mockImplementation(async (opts) => {
    const events = opts.relays[0] === slow ? await pending.promise : [];
    opts.onComplete?.({
      eosed: true,
      status: 'complete',
      relays: [{ url: opts.relays[0], status: 'eose', received: events.length }],
    });
    return events;
  });
  try {
    await dmService.init(options);
    await flush();
    expect(setForwardSince).toHaveBeenCalledWith(self, fast, expect.any(Number));
    expect(jest.mocked(setForwardSince).mock.calls.some(([, url]) => url === slow)).toBe(false);
    changeAppState('background');
    changeAppState('active');
    await flush();
    expect(
      jest.mocked(getRelaySyncCursor).mock.calls.filter(([, url]) => url === slow),
    ).toHaveLength(1);
    expect(
      jest.mocked(getRelaySyncCursor).mock.calls.filter(([, url]) => url === fast),
    ).toHaveLength(2);
    expect(
      jest.mocked(relayPool.query).mock.calls.every(([opts]) => opts.relays.length === 1),
    ).toBe(true);
  } finally {
    dmService.destroy();
    pending.resolve([]);
    await flush();
  }
});

it.each(['closed', 'connection-failed', 'auth-failed'])(
  'retries only the relay with %s without sealing its gap',
  async (failure) => {
    jest.useFakeTimers();
    try {
      mockAppState = 'active';
      const broken = 'wss://broken.example';
      const healthy = 'wss://healthy.example';
      resolveMetadata.mockResolvedValue({ ...metadata(), dmRelays: [broken, healthy] });
      jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
      const alreadySeen = {
        id: 'old-replica-event',
        tags: [['p', self]],
        kind: 1059,
        created_at: 1,
      } as Event;
      mockProcessedIds.add(alreadySeen.id);
      let recovered = false;
      jest.mocked(relayPool.query).mockImplementation(async (opts) => {
        const interrupted = opts.relays[0] === broken && !recovered;
        const events = interrupted ? [alreadySeen] : [];
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [
            {
              url: opts.relays[0],
              status: failure === 'connection-failed' && interrupted ? 'connection-failed' : 'eose',
              received: events.length,
              reason: interrupted ? failure : undefined,
            },
          ],
        });
        return events;
      });
      await dmService.init(options);
      await flush();
      expect(setForwardSince).toHaveBeenCalledWith(self, healthy, expect.any(Number));
      expect(jest.mocked(setForwardSince).mock.calls.some(([, url]) => url === broken)).toBe(false);
      expect(setBackwardUntil).not.toHaveBeenCalled();
      recovered = true;
      await jest.advanceTimersByTimeAsync(1000);
      expect(setForwardSince).toHaveBeenCalledWith(self, broken, expect.any(Number));
      expect(
        jest.mocked(getRelaySyncCursor).mock.calls.filter(([, url]) => url === healthy),
      ).toHaveLength(1);
      expect(
        jest.mocked(getRelaySyncCursor).mock.calls.filter(([, url]) => url === broken),
      ).toHaveLength(2);
    } finally {
      dmService.destroy();
      jest.useRealTimers();
    }
  },
);

it('keeps a fixed page limit when a boundary second is full', async () => {
  mockAppState = 'active';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  try {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
    const events = Array.from(
      { length: 501 },
      (_, i) =>
        ({ id: `boundary-${i}`, tags: [['p', self]], kind: 1059, created_at: 1000 }) as Event,
    );
    for (const event of events) mockProcessedIds.add(event.id);
    jest.mocked(relayPool.query).mockImplementation(async (opts) => {
      const page = opts.filter!.until! < 1000 ? [] : events.slice(0, opts.filter!.limit!);
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: [{ url: opts.relays[0], status: 'eose', received: page.length }],
      });
      return page;
    });
    await dmService.init(options);
    await flush();
    expect(
      jest
        .mocked(relayPool.query)
        .mock.calls.map(([opts]) => [opts.filter?.until, opts.filter?.limit]),
    ).toEqual([
      [1000, 500],
      [999, 500],
    ]);
    expect(getProcessedGiftWrapIds).toHaveBeenCalledWith(
      events.slice(0, 500).map((event) => event.id),
    );
    expect(setForwardSince).toHaveBeenCalledWith(self, 'wss://fresh.example', 1000);
    expect(
      jest.mocked(setPendingForwardScan).mock.calls.map(([, , scan]) => scan.nextUntil),
    ).toEqual([1000, 999]);
  } finally {
    clock.mockRestore();
  }
});

it('accepts timeout EOSE as a completed history page and advances its watermark', async () => {
  mockAppState = 'active';
  jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
  jest.mocked(relayPool.query).mockImplementation(async (opts) => {
    opts.onComplete?.({
      eosed: true,
      status: 'complete',
      relays: [
        {
          url: opts.relays[0],
          status: 'eose',
          received: 0,
          reason: 'query timed out',
        },
      ],
    });
    return [];
  });
  await dmService.init(options);
  await flush();
  expect(relayPool.query).toHaveBeenCalledTimes(1);
  expect(jest.mocked(relayPool.query).mock.calls[0][0].timeoutMs).toBe(25_000);
  expect(setForwardSince).toHaveBeenCalledWith(self, 'wss://fresh.example', expect.any(Number));
});

it('rechecks the inclusive lower boundary second before completing forward coverage', async () => {
  mockAppState = 'active';
  const through = 177_500;
  const clock = jest.spyOn(Date, 'now').mockReturnValue(through * 1000);
  try {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 177_400, backwardUntil: 0 });
    const events = Array.from(
      { length: 501 },
      (_, i) => ({ id: `floor-${i}`, created_at: 1000 }) as Event,
    );
    for (const event of events) mockProcessedIds.add(event.id);
    jest.mocked(relayPool.query).mockImplementation(async (opts) => {
      const page = events.slice(0, opts.filter!.limit!);
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: [{ url: opts.relays[0], status: 'eose', received: page.length }],
      });
      return page;
    });
    await dmService.init(options);
    await flush();
    expect(
      jest
        .mocked(relayPool.query)
        .mock.calls.map(([opts]) => [opts.filter?.since, opts.filter?.until, opts.filter?.limit]),
    ).toEqual([
      [1000, through, 500],
      [1000, 1000, 500],
    ]);
    expect(getProcessedGiftWrapIds).toHaveBeenLastCalledWith(
      events.slice(0, 500).map((event) => event.id),
    );
    expect(setForwardSince).toHaveBeenCalledWith(self, 'wss://fresh.example', through);
  } finally {
    clock.mockRestore();
  }
});

it('resumes an interrupted forward window and catches up before overlapping deep history', async () => {
  mockAppState = 'active';
  const relay = 'wss://fresh.example';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  try {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 950 });
    for (const id of ['confirmed-forward', 'partial-forward']) mockProcessedIds.add(id);
    jest
      .mocked(relayPool.query)
      .mockImplementationOnce(async (opts) => {
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [{ url: relay, status: 'eose', received: 1 }],
        });
        return [{ id: 'confirmed-forward', created_at: 900 } as Event];
      })
      .mockImplementationOnce(async (opts) => {
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [
            { url: relay, status: 'eose', received: 1, reason: 'restricted: query interrupted' },
          ],
        });
        return [{ id: 'partial-forward', created_at: 800 } as Event];
      });
    await dmService.init(options);
    await flush();
    const checkpoint = { through: 1000, floor: 0, nextUntil: 900 };
    expect(jest.mocked(setPendingForwardScan).mock.calls.map(([, , scan]) => scan)).toEqual([
      { ...checkpoint, nextUntil: 1000 },
      checkpoint,
    ]);
    expect(getProcessedGiftWrapIds).toHaveBeenCalledWith(['partial-forward']);
    expect(setForwardSince).not.toHaveBeenCalled();
    expect(relayPool.query).toHaveBeenCalledTimes(2);
    expect(setBackwardUntil).not.toHaveBeenCalled();

    // Restart with a later clock and the persisted page checkpoint.
    dmService.destroy();
    clock.mockReturnValue(2_000_000);
    jest.mocked(getPendingForwardScan).mockResolvedValue(checkpoint);
    await dmService.init(options);
    await flush();
    expect(jest.mocked(relayPool.query).mock.calls.map(([opts]) => opts.filter?.until)).toEqual([
      1000, 900, 900, 2000, 950,
    ]);
    expect(jest.mocked(setForwardSince).mock.calls).toEqual([
      [self, relay, 1000],
      [self, relay, 2000],
    ]);
    expect(jest.mocked(setPendingForwardScan).mock.calls.at(-1)?.[2]).toEqual({
      through: 2000,
      floor: 0,
      nextUntil: 2000,
    });
    expect(setBackwardUntil).toHaveBeenCalledWith(self, relay, 0);
  } finally {
    clock.mockRestore();
  }
});

it('continues past a full timestamp boundary without expanding requests', async () => {
  mockAppState = 'active';
  const relay = 'wss://fresh.example';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
  try {
    const checkpoint = { through: 1000, floor: 0, nextUntil: 900 };
    jest.mocked(getPendingForwardScan).mockResolvedValue(checkpoint);
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
    const events = Array.from(
      { length: 3200 },
      (_, i) => ({ id: `saturated-${i}`, created_at: 900 }) as Event,
    );
    for (const event of events) mockProcessedIds.add(event.id);
    jest.mocked(relayPool.query).mockImplementation(async (opts) => {
      const page = events.slice(0, opts.filter!.limit!);
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: [{ url: relay, status: 'eose', received: page.length }],
      });
      return page;
    });
    await dmService.init(options);
    await flush();
    expect(
      jest
        .mocked(relayPool.query)
        .mock.calls.map(([opts]) => [opts.filter?.until, opts.filter?.limit]),
    ).toEqual([
      [900, 500],
      [899, 500],
    ]);
    expect(setPendingForwardScan).toHaveBeenCalledWith(self, relay, {
      ...checkpoint,
      nextUntil: 899,
    });
    expect(setForwardSince).toHaveBeenCalledWith(self, relay, 1000);
  } finally {
    clock.mockRestore();
  }
});

describe('deep history decryption cutoff', () => {
  const relay = 'wss://fresh.example';
  const start = 1_700_000_000;
  const month = 30 * 86400;
  const content = Buffer.alloc(579).toString('base64');
  const wrap = (id: string, created_at: number) =>
    ({ id, created_at, kind: 1059, tags: [['p', self]], content }) as Event;
  const failures = (count: number) =>
    Array.from({ length: count }, (_, i) => wrap(String(i), start - i));
  const mismatch = { status: 'failed', reason: 'outer-auth-failed' } as const;

  beforeEach(() => {
    mockAppState = 'active';
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: null, backwardUntil: null });
    jest.mocked(unwrapGiftWrapForAccount).mockResolvedValue(mismatch);
  });

  function page(events: Event[], complete = true) {
    jest.mocked(relayPool.query).mockImplementationOnce(async (opts) => {
      mockAppState = 'background'; // Avoid foreground UI timers during the admitted pass.
      if (complete)
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [{ url: opts.relays[0], status: 'eose', received: events.length }],
        });
      return events;
    });
  }

  async function runHistory() {
    await dmService.init(options);
    await Promise.all(
      (dmService as unknown as { inFlightHistoryTasks: Set<Promise<void>> }).inFlightHistoryTasks,
    );
  }

  it('counts distinct failures across inclusive pages and stops on the 100th without another request', async () => {
    const first = failures(98);
    page(first);
    page([
      first[97],
      wrap('99', start - month - 1),
      wrap('100', start - month - 2),
      wrap('older', start - month - 3),
    ]);
    await runHistory();
    expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(100);
    expect(relayPool.query).toHaveBeenCalledTimes(2);
    expect(setBackwardUntil).toHaveBeenCalledTimes(2);
    expect(setBackwardUntil).toHaveBeenLastCalledWith(self, relay, 0);
  });

  it('requires strictly more than 30 days even after 100 failures', async () => {
    page([
      ...failures(99),
      wrap('exact', start - month),
      wrap('over', start - month - 1),
      wrap('older', start - month - 2),
    ]);
    await runHistory();
    expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(101);
    expect(relayPool.query).toHaveBeenCalledTimes(1);
    expect(setBackwardUntil).toHaveBeenCalledWith(self, relay, 0);
  });

  it.each([
    ['truncated payload', { content: Buffer.alloc(578).toString('base64') }],
    ['fractional timestamp', { created_at: start - month - 0.5 }],
  ] as const)('skips a %s when checking the 100th failure', async (_, fields) => {
    page([
      ...failures(99),
      { ...wrap('malformed', start - month - 1), ...fields },
      wrap('100', start - month - 2),
      wrap('older', start - month - 3),
    ]);
    await runHistory();
    expect(jest.mocked(unwrapGiftWrapForAccount).mock.calls.at(-1)?.[0].id).toBe('100');
    expect(relayPool.query).toHaveBeenCalledTimes(1);
  });

  it.each(['processed', 'decrypted', 'unsupported', 'inner-invalid', 'invalid'] as const)(
    'handles an envelope classified as %s within a failure run',
    async (kind) => {
      const middle = wrap('middle', start - month);
      if (kind === 'processed') mockProcessedIds.add(middle.id);
      jest.mocked(unwrapGiftWrapForAccount).mockImplementation(async (event) => {
        if (event.id !== middle.id) return mismatch;
        if (kind === 'invalid') return { status: 'failed' };
        if (kind === 'inner-invalid') return { status: 'failed', reason: 'inner-invalid' };
        if (kind === 'unsupported')
          return { status: 'unsupported', reason: 'missing-encryption-key-tag' };
        return {
          status: 'decrypted',
          value: {
            giftWrap: event,
            seal: event,
            senderEncryptionPubkey: oldKey,
            rumor: { created_at: Math.floor(Date.now() / 1000) + 86400 } as Rumor,
          },
        };
      });
      page([
        ...failures(kind === 'invalid' ? 98 : 99),
        middle,
        wrap('next', start - month - 1),
        wrap('last', start - month - 2),
      ]);
      await runHistory();
      expect(jest.mocked(unwrapGiftWrapForAccount).mock.calls.at(-1)?.[0].id).toBe('last');
      expect(relayPool.query).toHaveBeenCalledTimes(kind === 'invalid' ? 1 : 2);
    },
  );

  it('resets on a cached outer success even when the inner message was rejected', async () => {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: start });
    const readable = wrap('bad-seal', start - month);
    jest
      .mocked(unwrapGiftWrapForAccount)
      .mockResolvedValueOnce({ status: 'failed', reason: 'inner-invalid' });
    page([readable]);
    page([]);
    page([
      ...failures(99),
      readable,
      wrap('next', start - month - 1),
      wrap('last', start - month - 2),
    ]);
    await runHistory();
    expect(jest.mocked(unwrapGiftWrapForAccount).mock.calls.at(-1)?.[0].id).toBe('last');
    expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(102);
    expect(mockProcessedIds.has(readable.id)).toBe(false);
  });

  it('counts cached failures once per relay even when a forward scan decoded them first', async () => {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: start });
    const events = [...failures(99), wrap('100', start - month - 1)];
    page(events);
    page([]);
    page([...events, wrap('older', start - month - 2)]);
    await runHistory();
    expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(100);
    expect(relayPool.query).toHaveBeenCalledTimes(3);
    expect(setBackwardUntil).toHaveBeenCalledTimes(1);
    expect(setBackwardUntil).toHaveBeenCalledWith(self, relay, 0);
  });

  it('keeps the count independent for each relay', async () => {
    const other = 'wss://other.example';
    resolveMetadata.mockResolvedValue({ ...metadata(), dmRelays: [relay, other] });
    const queries = new Map<string, number>();
    jest.mocked(relayPool.query).mockImplementation(async (opts) => {
      mockAppState = 'background';
      const url = opts.relays[0];
      const count = queries.get(url) ?? 0;
      queries.set(url, count + 1);
      const events = count
        ? []
        : [
            ...failures(60).map((event) => ({ ...event, id: url + event.id })),
            wrap(url + 'tail', start - month - 1),
          ];
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: [{ url, status: 'eose', received: events.length }],
      });
      return events;
    });
    await runHistory();
    expect(queries.get(relay)).toBe(2);
    expect(queries.get(other)).toBe(2);
    expect(setBackwardUntil).toHaveBeenCalledWith(self, relay, 0);
    expect(setBackwardUntil).toHaveBeenCalledWith(self, other, 0);
  });

  it('never cuts short a forward gap or reopens completed deep history', async () => {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 1, backwardUntil: 0 });
    page([...failures(99), wrap('100', start - month - 1), wrap('older', start - month - 2)]);
    await runHistory();
    expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(101);
    expect(relayPool.query).toHaveBeenCalledTimes(2);
    expect(setForwardSince).toHaveBeenCalledTimes(1);
    expect(setBackwardUntil).not.toHaveBeenCalled();
  });

  it('processes the rest of an interrupted page without declaring completion', async () => {
    page(
      [...failures(99), wrap('100', start - month - 1), wrap('older', start - month - 2)],
      false,
    );
    await runHistory();
    expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(101);
    expect(setBackwardUntil).not.toHaveBeenCalled();
  });
});

it('resumes deep history from the last completed page after an interrupted page', async () => {
  mockAppState = 'active';
  const relay = 'wss://fresh.example';
  const clock = jest.spyOn(Date, 'now').mockReturnValue(10_000_000);
  try {
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 9000, backwardUntil: 1000 });
    for (const id of ['confirmed-page', 'partial-page']) mockProcessedIds.add(id);
    jest
      .mocked(relayPool.query)
      .mockImplementationOnce(async (opts) => {
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [{ url: relay, status: 'eose', received: 0 }],
        });
        return [];
      })
      .mockImplementationOnce(async (opts) => {
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [{ url: relay, status: 'eose', received: 1 }],
        });
        return [
          { id: 'confirmed-page', tags: [['p', self]], kind: 1059, created_at: 900 } as Event,
        ];
      })
      .mockImplementationOnce(async (opts) => {
        opts.onComplete?.({
          eosed: true,
          status: 'complete',
          relays: [
            { url: relay, status: 'eose', received: 1, reason: 'restricted: query interrupted' },
          ],
        });
        return [{ id: 'partial-page', tags: [['p', self]], kind: 1059, created_at: 800 } as Event];
      });
    await dmService.init(options);
    await flush();
    expect(setBackwardUntil).toHaveBeenCalledTimes(1);
    expect(setBackwardUntil).toHaveBeenCalledWith(self, relay, 900);
    expect(getProcessedGiftWrapIds).toHaveBeenCalledWith(['partial-page']);
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 10_000, backwardUntil: 900 });
    changeAppState('background');
    changeAppState('active');
    await flush();
    expect(jest.mocked(relayPool.query).mock.calls[3][0].filter?.until).toBe(900);
    expect(setBackwardUntil).toHaveBeenCalledWith(self, relay, 0);
  } finally {
    clock.mockRestore();
  }
});

it('routes a wrapped message deletion without publishing a new-message arrival', async () => {
  await dmService.init(options);
  const wrap = { id: 'deletion-wrap', tags: [['p', self]], kind: 1059 } as Event;
  const rumor: Rumor = {
    id: 'deletion-id',
    pubkey: self,
    created_at: 1,
    kind: 5,
    content: '',
    tags: [['e', oldKey]],
  };
  jest.mocked(unwrapGiftWrapForAccount).mockResolvedValue({
    status: 'decrypted',
    value: { giftWrap: wrap, seal: wrap, rumor, senderEncryptionPubkey: oldKey },
  });
  const receive = dmService as unknown as {
    applyMessageDeletion: (...args: unknown[]) => Promise<boolean>;
  };
  const apply = jest.spyOn(receive, 'applyMessageDeletion').mockResolvedValue(true);
  const onNewMessage = jest.fn();
  const stop = dmService.addListener({ onNewMessage });
  try {
    live().onEvent(wrap, 'wss://fresh.example');
    await flush();
    expect(apply).toHaveBeenCalledWith(self, rumor, true, expect.any(Function));
    expect(markGiftWrapProcessed).toHaveBeenCalledWith(wrap.id, self);
    expect(onNewMessage).not.toHaveBeenCalled();
  } finally {
    stop();
    apply.mockRestore();
  }
});

it.each([false, true])(
  'writes each history envelope before decoding the next and checkpoints only on success (write failure=%s)',
  async (fail) => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
    const relay = 'wss://fresh.example';
    const events = [14, 7, 5].map(
      (kind, index) =>
        ({
          id: `wrap-${kind}`,
          kind: 1059,
          created_at: 900 - index,
          tags: [['p', self]],
        }) as Event,
    );
    const rumors = new Map(
      events.map((wrap, index) => [
        wrap.id,
        {
          id: `rumor-${index}`,
          pubkey: self,
          kind: [14, 7, 5][index],
          created_at: 850 + index,
          content: '',
          tags: [['p', oldKey]],
        } as Rumor,
      ]),
    );
    const writes: number[] = [];
    const settled = deferred<void>();
    const receiver = dmService as unknown as {
      applyMessageDeletion(
        account: string,
        rumor: Rumor,
        keepPending: boolean,
        isCurrent: () => boolean,
      ): Promise<boolean>;
      storeRumor(rumor: Rumor): Promise<boolean>;
    };
    const apply = jest
      .spyOn(receiver, 'applyMessageDeletion')
      .mockImplementation(async (_account, rumor) => {
        expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(3);
        writes.push(rumor.kind);
        return true;
      });
    const store = jest.spyOn(receiver, 'storeRumor').mockImplementation(async (rumor) => {
      expect(unwrapGiftWrapForAccount).toHaveBeenCalledTimes(writes.length + 1);
      writes.push(rumor.kind);
      if (fail && rumor.kind === 7) {
        settled.resolve();
        throw new Error('Reaction write interrupted');
      }
      return true;
    });
    jest.mocked(getRelaySyncCursor).mockResolvedValue({ forwardSince: 999, backwardUntil: 0 });
    jest.mocked(setPendingForwardScan).mockImplementation(async (_account, _relay, scan) => {
      if (scan.nextUntil === 898) settled.resolve();
    });
    jest.mocked(unwrapGiftWrapForAccount).mockImplementation(async (wrap) => ({
      status: 'decrypted',
      value: {
        giftWrap: wrap,
        seal: wrap,
        rumor: rumors.get(wrap.id)!,
        senderEncryptionPubkey: oldKey,
      },
    }));
    jest.mocked(relayPool.query).mockImplementationOnce(async (opts) => {
      changeAppState('background');
      opts.onComplete?.({
        eosed: true,
        status: 'complete',
        relays: [{ url: relay, status: 'eose', received: 3 }],
      });
      return events;
    });
    const onNewMessage = jest.fn();
    const stop = dmService.addListener({ onNewMessage });
    try {
      mockAppState = 'active';
      await dmService.init(options);
      await settled.promise;
      await flush();
      expect(writes).toEqual(fail ? [14, 7] : [14, 7, 5]);
      expect(mockProcessedIds).toEqual(
        new Set(fail ? ['wrap-14'] : events.map((event) => event.id)),
      );
      expect(onNewMessage).not.toHaveBeenCalled();
      if (fail) {
        expect(setPendingForwardScan).toHaveBeenCalledTimes(1);
        expect(setForwardSince).not.toHaveBeenCalled();
      } else {
        expect(setForwardSince).toHaveBeenCalledWith(self, relay, 1000);
      }
    } finally {
      stop();
      apply.mockRestore();
      store.mockRestore();
      clock.mockRestore();
    }
  },
);

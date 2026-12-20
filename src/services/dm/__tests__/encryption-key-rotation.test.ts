import { getPublicKey, generateSecretKey, type Event } from 'nostr-tools';

import { platform, type AppStateStatus } from '@/platform';
import {
  generateEncryptionKeypair,
  loadEncryptionKeypair,
  publishEncryptionKeyAnnouncement,
} from '../encryption-key.service';
import {
  rotateEncryptionKeyIfDue,
  startEncryptionKeyRotationChecks,
} from '../encryption-key-rotation.service';
import { dmService } from '../dm.service';
import { getReplaceableEvent } from '../../relay/replaceable-events.service';
import { getKeyRotationIntervalDays } from '../encryption-key-rotation-prefs';
import { selfEventStream } from '../../self-events/self-event-stream.service';
import { relayMessageOutbox } from '../relay-message-outbox';

jest.mock('@/platform/vault-access', () => ({ vaultAccess: { execute: jest.fn() } }));
jest.mock('@/platform', () => ({
  platform: { appState: { currentState: jest.fn(), addChangeListener: jest.fn() } },
}));
jest.mock('../../account/account.service', () => ({
  getAccount: jest.fn(async () => ({})),
  setAccountEncryptionPubkey: jest.fn(),
}));
jest.mock('../../relay/relay-list.service', () => ({
  loadAccountDmRelays: jest.fn(),
  ownKeyAnnouncementRelays: jest.fn(),
}));
jest.mock('../../self-events/self-event-stream.service', () => ({
  selfEventStream: { hasCaughtUpKeyAnnouncement: jest.fn() },
}));
jest.mock('../../signer/signer-factory', () => ({ createSigner: jest.fn(async () => ({})) }));
jest.mock('../relay-message-outbox', () => ({ relayMessageOutbox: { isSending: jest.fn() } }));
jest.mock('../../relay/configuration-publish.service', () => ({}));
jest.mock('../../relay/relay-pool', () => ({}));
jest.mock('../../relay/replaceable-events.service', () => ({ getReplaceableEvent: jest.fn() }));
jest.mock('../dm.service', () => ({
  dmService: {
    getAccountPubkey: jest.fn(),
    getLatestKeyAnnouncement: jest.fn(),
    destroy: jest.fn(),
    init: jest.fn(),
  },
}));
jest.mock('../encryption-key-rotation-prefs', () => ({ getKeyRotationIntervalDays: jest.fn() }));
jest.mock('../encryption-key.service', () => ({
  ...jest.requireActual('../encryption-key.service'),
  generateEncryptionKeypair: jest.fn(),
  loadEncryptionKeypair: jest.fn(),
  publishEncryptionKeyAnnouncement: jest.fn(),
}));

const account = 'a'.repeat(64);
const pubkey = getPublicKey(generateSecretKey());
const day = 86400;
const now = 40 * day;
const currentKey = {
  pubkey,
  createdAt: 10 * day,
  key: { account, pubkey, role: 'messaging' as const },
};
const context = {
  accountPubkey: account,
  now,
  prepare: async () => ({ signer: {} as never, dmRelays: [], announcementRelays: [] }),
};

function announcement(createdAt: number, announcedPubkey = pubkey): Event {
  return {
    kind: 10044,
    pubkey: account,
    id: String(createdAt),
    created_at: createdAt,
    content: '',
    sig: '',
    tags: [['n', announcedPubkey]],
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(dmService.getAccountPubkey).mockReturnValue(account);
  jest.mocked(dmService.getLatestKeyAnnouncement).mockReturnValue(null);
  jest.mocked(getKeyRotationIntervalDays).mockResolvedValue(7);
  jest.mocked(generateEncryptionKeypair).mockResolvedValue(currentKey);
  jest.mocked(loadEncryptionKeypair).mockResolvedValue(currentKey);
});

it.each([
  ['a recent announcement', announcement(now - day), false],
  ['an announcement exactly at the interval', announcement(now - 7 * day), true],
  ['a missing announcement', null, false],
  ['a different key', announcement(now - 8 * day, getPublicKey(generateSecretKey())), false],
] as const)('uses the declaration date with %s', async (_case, event, due) => {
  jest.mocked(getReplaceableEvent).mockResolvedValue(event);
  await expect(rotateEncryptionKeyIfDue(context)).resolves.toBe(due);
  expect(publishEncryptionKeyAnnouncement).toHaveBeenCalledTimes(due ? 1 : 0);
});

it('prefers a newer live announcement while its cache write is pending', async () => {
  jest.mocked(getReplaceableEvent).mockResolvedValue(announcement(now - 10 * day));
  jest.mocked(dmService.getLatestKeyAnnouncement).mockReturnValue(announcement(now - day));
  await expect(rotateEncryptionKeyIfDue(context)).resolves.toBe(false);
  expect(generateEncryptionKeypair).not.toHaveBeenCalled();
});

it('does not restore the old DM session after switching accounts during publication', async () => {
  const session = new AbortController();
  jest.mocked(getReplaceableEvent).mockResolvedValue(announcement(now - 8 * day));
  jest.mocked(publishEncryptionKeyAnnouncement).mockImplementationOnce(async () => {
    session.abort();
    jest.mocked(dmService.getAccountPubkey).mockReturnValue('d'.repeat(64));
    return announcement(now);
  });

  await expect(rotateEncryptionKeyIfDue({ ...context, signal: session.signal })).resolves.toBe(
    true,
  );
  expect(dmService.init).not.toHaveBeenCalled();
});

it('binds the restored DM session to the account lifecycle signal', async () => {
  const session = new AbortController();
  jest.mocked(getReplaceableEvent).mockResolvedValue(announcement(now - 8 * day));

  await expect(rotateEncryptionKeyIfDue({ ...context, signal: session.signal })).resolves.toBe(
    true,
  );
  expect(dmService.init).toHaveBeenCalledWith({
    accountPubkey: account,
    dmRelays: [],
    abort: session.signal,
  });
});

describe('foreground rotation checks', () => {
  let session: AbortController;
  let onAppState: (state: AppStateStatus) => void;
  const unsubscribe = jest.fn();

  function enter(state: AppStateStatus) {
    jest.mocked(platform.appState.currentState).mockReturnValue(state);
    onAppState(state);
  }

  beforeEach(() => {
    jest.useFakeTimers({ now: now * 1000 });
    session = new AbortController();
    jest.mocked(platform.appState.currentState).mockReturnValue('active');
    jest.mocked(platform.appState.addChangeListener).mockImplementation((listener) => {
      onAppState = listener;
      return unsubscribe;
    });
    jest.mocked(getReplaceableEvent).mockResolvedValue(announcement(now - day));
    jest.mocked(selfEventStream.hasCaughtUpKeyAnnouncement).mockReturnValue(true);
    jest.mocked(relayMessageOutbox.isSending).mockReturnValue(false);
  });

  afterEach(() => {
    session.abort();
    jest.useRealTimers();
  });

  it('checks on startup, daily in the foreground, and when returning', async () => {
    startEncryptionKeyRotationChecks(account, session.signal);
    await jest.advanceTimersByTimeAsync(0);
    expect(getKeyRotationIntervalDays).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(day * 1000);
    expect(getKeyRotationIntervalDays).toHaveBeenCalledTimes(2);
    enter('background');
    await jest.advanceTimersByTimeAsync(day * 1000);
    expect(getKeyRotationIntervalDays).toHaveBeenCalledTimes(2);
    enter('active');
    enter('active');
    await jest.advanceTimersByTimeAsync(0);
    expect(getKeyRotationIntervalDays).toHaveBeenCalledTimes(3);
    session.abort();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(day * 1000);
    expect(getKeyRotationIntervalDays).toHaveBeenCalledTimes(3);
  });

  it('retries a due key after relay catch-up and after sending finishes', async () => {
    jest.mocked(getReplaceableEvent).mockResolvedValue(announcement(now - 8 * day));
    jest.mocked(selfEventStream.hasCaughtUpKeyAnnouncement).mockReturnValue(false);
    startEncryptionKeyRotationChecks(account, session.signal);
    await jest.advanceTimersByTimeAsync(0);
    expect(generateEncryptionKeypair).not.toHaveBeenCalled();
    jest.mocked(selfEventStream.hasCaughtUpKeyAnnouncement).mockReturnValue(true);
    jest.mocked(relayMessageOutbox.isSending).mockReturnValue(true);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(generateEncryptionKeypair).not.toHaveBeenCalled();
    jest.mocked(relayMessageOutbox.isSending).mockReturnValue(false);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(generateEncryptionKeypair).toHaveBeenCalledTimes(1);
  });
});

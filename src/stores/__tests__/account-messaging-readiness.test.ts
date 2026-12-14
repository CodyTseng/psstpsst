import type { Event } from 'nostr-tools';

import { useActiveAccount } from '../active-account.store';
import { dmService } from '@/services/dm/dm.service';
import { resolveMessagingMetadata, type MessagingMetadata } from '@/services/dm/messaging-metadata';
import { initializeGeneratedAccount } from '@/services/account/generated-account-setup';
import {
  getAccount,
  getActiveAccountPubkey,
  setAccountEncryptionPubkey,
} from '@/services/account/account.service';
import {
  loadEncryptionKeypair,
  hasEncryptionKey,
  publishEncryptionKeyAnnouncement,
} from '@/services/dm/encryption-key.service';
import { waitForMessagingSendReadiness } from '@/services/dm/messaging-send-readiness';
import { startEncryptionKeyRotationChecks } from '@/services/dm/encryption-key-rotation.service';
import { ConfigurationChangedError } from '@/services/relay/configuration-publish.service';
import { getStartupProfiles } from '@/services/conversation/inbox';
import {
  cacheSessionProfile,
  getSessionCachedProfile,
  type ProfileRow,
} from '@/services/profile/profile-session-cache';
jest.mock('@/services/signer/signer-sessions', () => ({
  endAccountSignerSession: jest.fn(async () => {}),
}));

jest.mock('@/services/conversation/inbox', () => ({ getStartupProfiles: jest.fn() }));
jest.mock('@/services/account/generated-account-setup', () => ({
  initializeGeneratedAccount: jest.fn(),
}));
jest.mock('@/services/notifications/push-registration.service', () => ({
  pushRegistrationService: { reconcile: jest.fn() },
}));
jest.mock('@/services/relay/configuration-publish.service', () => ({
  ConfigurationChangedError: class extends Error {},
  configurationPublisher: { start: jest.fn(), stop: jest.fn() },
}));
jest.mock('@/services/account/account.service', () => ({
  getAccount: jest.fn(async () => ({
    signerType: 'nsec',
    signerPayload: '',
    localSetupPending: false,
  })),
  getActiveAccountPubkey: jest.fn(async () => 'account'),
  migrateNip46BunkerSecrets: jest.fn(),
  setAccountEncryptionPubkey: jest.fn(),
  clearActiveAccountPubkey: jest.fn(),
  setActiveAccountPubkey: jest.fn(),
}));
jest.mock('@/services/dm/dm.service', () => ({
  dmService: {
    init: jest.fn(),
    destroy: jest.fn(),
    expireDisappearingMessages: jest.fn(async () => null),
  },
}));
jest.mock('@/services/dm/encryption-key-rotation.service', () => ({
  startEncryptionKeyRotationChecks: jest.fn(),
}));
jest.mock('@/services/relay/relay-pool', () => ({ relayPool: { destroy: jest.fn() } }));
jest.mock('@/services/relay/relay-list.service', () => ({
  loadAccountDmRelays: async () => ['wss://fresh.example'],
  ownKeyAnnouncementRelays: async () => [],
}));
jest.mock('@/services/signer/signer-factory', () => ({
  createSigner: async () => ({ signEvent: jest.fn() }),
}));
jest.mock('@/services/dm/messaging-metadata', () => ({
  resolveMessagingMetadata: jest.fn(),
  MessagingKeySyncRequiredError: class extends Error {},
  MessagingMetadataUnavailableError: class extends Error {},
}));
jest.mock('@/services/dm/encryption-key.service', () => ({
  loadEncryptionKeypair: jest.fn(),
  hasEncryptionKey: jest.fn(async () => false),
  publishEncryptionKeyAnnouncement: jest.fn(),
  getEncryptionPubkeyFromEvent: (event: Event) => event.tags[0][1],
  getEncryptionKeyAnnouncementCreatedAt: (event: Event | null) => event?.created_at ?? null,
}));

function metadata(key = 'old-key', createdAt = 10): MessagingMetadata {
  return {
    accountPubkey: 'account',
    dmRelays: ['wss://fresh.example'],
    announcementRelays: [],
    announcement: {
      id: `announcement-${key}`,
      pubkey: 'account',
      kind: 10044,
      created_at: createdAt,
      tags: [['n', key]],
    } as Event,
  };
}
const resolveMetadata = jest.mocked(resolveMessagingMetadata);
const loadKeys = jest.mocked(loadEncryptionKeypair);
function hold<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function flush() {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

function localProfile(pubkey: string): ProfileRow {
  return {
    pubkey,
    name: 'Local name',
    displayName: 'Local display name',
    picture: 'https://example.com/avatar.png',
    about: null,
    nip05: null,
    lud06: null,
    lud16: null,
    rawEvent: null,
    fetchedAt: 1,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(hasEncryptionKey).mockResolvedValue(false);
  jest
    .mocked(publishEncryptionKeyAnnouncement)
    .mockImplementation(
      async ({ encryptionPubkey }) => metadata(encryptionPubkey, 20).announcement!,
    );
  jest.mocked(getAccount).mockResolvedValue({
    signerType: 'nsec',
    signerPayload: '',
    localSetupPending: false,
  } as never);
  jest.mocked(initializeGeneratedAccount).mockReset();
  jest.mocked(dmService.init).mockReset();
  jest.mocked(getStartupProfiles).mockReset().mockResolvedValue([]);
  useActiveAccount.setState({
    activePubkey: null,
    status: 'idle',
    syncTargetPubkey: null,
    error: null,
  });
  loadKeys.mockResolvedValue({
    pubkey: 'old-key',
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 1,
    generatedLocally: true,
  });
  resolveMetadata.mockResolvedValue(metadata());
});
afterEach(async () => {
  await useActiveAccount.getState().signOut();
});

it('holds local history behind the cold-start expiry sweep', async () => {
  const pending = hold<null>();
  jest.mocked(dmService.expireDisappearingMessages).mockReturnValueOnce(pending.promise);
  const opening = useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(dmService.expireDisappearingMessages).toHaveBeenCalledWith('account');
  expect(useActiveAccount.getState()).toMatchObject({ activePubkey: null, status: 'loading' });
  pending.resolve(null);
  await opening;
  expect(useActiveAccount.getState()).toMatchObject({ activePubkey: 'account', status: 'ready' });
});

it.each(['missing', 'unreadable'])('still opens if the local profile is %s', async (localState) => {
  const account = `profile-${localState}`;
  jest.mocked(getActiveAccountPubkey).mockResolvedValueOnce(account);
  if (localState === 'unreadable') {
    jest.mocked(getStartupProfiles).mockRejectedValueOnce(new Error('Local profile unavailable'));
  }
  await useActiveAccount.getState().loadFromStorage();
  expect(useActiveAccount.getState()).toMatchObject({ status: 'ready', activePubkey: account });
  expect(getSessionCachedProfile(account)).toBeNull();
});

it('opens the inbox without waiting for a slow profile and discards it after sign-out', async () => {
  const pubkey = 'slow-profile';
  jest.mocked(getActiveAccountPubkey).mockResolvedValueOnce(pubkey);
  const pending = hold<ProfileRow[]>();
  jest.mocked(getStartupProfiles).mockReturnValueOnce(pending.promise);
  await useActiveAccount.getState().loadFromStorage();
  expect(useActiveAccount.getState()).toMatchObject({ activePubkey: pubkey, status: 'ready' });
  await useActiveAccount.getState().signOut();
  pending.resolve([localProfile(pubkey)]);
  await flush();
  expect(getSessionCachedProfile(pubkey)).toBeNull();
});

it('makes a locally resolved profile available at the first ready state while offline', async () => {
  const row = localProfile('account');
  const member = localProfile('group-member');
  jest.mocked(getStartupProfiles).mockResolvedValueOnce([row, member]);
  resolveMetadata.mockReturnValueOnce(hold<MessagingMetadata>().promise);
  const firstReadyProfiles: (ProfileRow | null)[] = [];
  const unsubscribe = useActiveAccount.subscribe((state) => {
    if (state.status === 'ready' && state.activePubkey) {
      firstReadyProfiles.push(getSessionCachedProfile(state.activePubkey));
    }
  });

  try {
    await useActiveAccount.getState().loadFromStorage();
    expect(getStartupProfiles).toHaveBeenCalledWith('account');
    expect(firstReadyProfiles).toEqual([row]);
    expect(getSessionCachedProfile(member.pubkey)).toBe(member);
    expect(dmService.init).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});

it.each(['signed event', 'legacy row'])(
  'keeps the newest %s when startup and a mounted view read different snapshots',
  async (format) => {
    const pubkey = `profile-${format}`;
    const older = localProfile(pubkey);
    const newer = { ...older, displayName: 'Updated name', fetchedAt: 2 };
    if (format === 'signed event') {
      older.rawEvent = {
        kind: 0,
        pubkey,
        created_at: 1,
        id: 'old',
        tags: [],
        content: '{}',
        sig: '',
      };
      newer.rawEvent = { ...older.rawEvent, created_at: 2, id: 'new' };
      older.fetchedAt = 3;
    }
    const expiry = hold<null>();
    jest.mocked(getActiveAccountPubkey).mockResolvedValueOnce(pubkey);
    jest.mocked(getStartupProfiles).mockResolvedValueOnce([newer]);
    jest.mocked(dmService.expireDisappearingMessages).mockReturnValueOnce(expiry.promise);
    resolveMetadata.mockReturnValueOnce(hold<MessagingMetadata>().promise);
    const opening = useActiveAccount.getState().loadFromStorage();
    await flush();
    expect(getStartupProfiles).toHaveBeenCalledWith(pubkey);
    cacheSessionProfile(older);
    expiry.resolve(null);
    await opening;
    expect(useActiveAccount.getState().status).toBe('ready');
    expect(getSessionCachedProfile(pubkey)).toBe(newer);
    expect(cacheSessionProfile(older)).toBe(newer);
  },
);

it('shows local history while awaiting metadata but does not initialize receiving', async () => {
  const pending = hold<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(useActiveAccount.getState().status).toBe('ready');
  expect(dmService.init).not.toHaveBeenCalled();
  pending.resolve(metadata());
  await flush();
  expect(dmService.init).toHaveBeenCalledWith(
    expect.objectContaining({
      accountPubkey: 'account',
      dmRelays: ['wss://fresh.example'],
      metadata: metadata(),
    }),
  );
});

it.each([1, 2])(
  'transfers a different key with announcement time %i at or after local creation',
  async (createdAt) => {
    resolveMetadata.mockResolvedValue(metadata('new-key', createdAt));
    await useActiveAccount.getState().loadFromStorage();
    await flush();
    expect(useActiveAccount.getState().status).toBe('need_sync');
    expect(useActiveAccount.getState().syncKeyUpdated).toBe(true);
    expect(dmService.init).not.toHaveBeenCalled();
    expect(publishEncryptionKeyAnnouncement).not.toHaveBeenCalled();
    loadKeys.mockResolvedValue({
      pubkey: 'new-key',
      key: { account: 'test-account', role: 'messaging' },
      createdAt: 2,
    });
    await useActiveAccount.getState().completeSync();
    expect(resolveMetadata).toHaveBeenCalledTimes(2);
    expect(dmService.init).toHaveBeenCalledTimes(1);
    expect(useActiveAccount.getState().status).toBe('ready');
  },
);

it('opens immediately after a signed key reset but holds messaging until relay reconciliation', async () => {
  const saved = metadata('reset-key', 20);
  const lookup = hold<MessagingMetadata>();
  const messaging = hold<void>();
  loadKeys.mockResolvedValue({
    pubkey: 'reset-key',
    key: { account: 'account', role: 'messaging' },
    createdAt: 20,
    generatedLocally: true,
  });
  resolveMetadata.mockReturnValueOnce(lookup.promise);
  jest.mocked(dmService.init).mockReturnValueOnce(messaging.promise);
  useActiveAccount.setState({ status: 'need_sync', syncTargetPubkey: 'account' });

  await useActiveAccount.getState().completeKeyReset('account');
  expect(useActiveAccount.getState()).toMatchObject({
    status: 'ready',
    activePubkey: 'account',
    syncTargetPubkey: null,
  });
  expect(dmService.expireDisappearingMessages).toHaveBeenCalledWith('account');
  expect(dmService.init).not.toHaveBeenCalled();

  let sendReady = false;
  const readiness = waitForMessagingSendReadiness('account').then(() => {
    sendReady = true;
  });
  await flush();
  expect(resolveMetadata).toHaveBeenCalledWith(
    'account',
    expect.objectContaining({ requireWireEose: true }),
  );
  expect(dmService.init).not.toHaveBeenCalled();
  expect(sendReady).toBe(false);
  lookup.resolve(saved);
  await flush();
  expect(dmService.init).toHaveBeenCalledWith({
    accountPubkey: 'account',
    dmRelays: saved.dmRelays,
    metadata: saved,
    abort: expect.any(AbortSignal),
  });
  expect(sendReady).toBe(false);
  messaging.resolve();
  await readiness;
  expect(startEncryptionKeyRotationChecks).toHaveBeenCalledWith('account', expect.any(AbortSignal));
});

it('returns to sync before opening messaging if relay reconciliation finds a newer key', async () => {
  loadKeys.mockResolvedValue({
    pubkey: 'reset-key',
    key: { account: 'account', role: 'messaging' },
    createdAt: 20,
    generatedLocally: true,
  });
  resolveMetadata.mockResolvedValueOnce(metadata('newer-key', 21));
  useActiveAccount.setState({ status: 'need_sync', syncTargetPubkey: 'account' });

  await useActiveAccount.getState().completeKeyReset('account');
  await flush();
  expect(useActiveAccount.getState()).toMatchObject({
    status: 'need_sync',
    activePubkey: null,
    syncTargetPubkey: 'account',
    syncKeyUpdated: true,
  });
  expect(dmService.init).not.toHaveBeenCalled();
  await expect(waitForMessagingSendReadiness('account')).rejects.toThrow('must be synchronized');
});

it('does not route a different active account to sync when an older resync write finishes', async () => {
  const pending = hold<void>();
  jest.mocked(setAccountEncryptionPubkey).mockReturnValueOnce(pending.promise);
  useActiveAccount.setState({ status: 'ready', activePubkey: 'account' });

  const resync = useActiveAccount.getState().requireResync('newer-key');
  expect(setAccountEncryptionPubkey).toHaveBeenCalledWith('account', 'newer-key');
  await useActiveAccount.getState().setActive('other-account');
  pending.resolve();
  await resync;
  expect(useActiveAccount.getState()).toMatchObject({
    status: 'ready',
    activePubkey: 'other-account',
    syncTargetPubkey: null,
  });
});

it('reuses a locally saved reset key and queues its announcement before initializing messages', async () => {
  const stale = metadata('old-key', 10);
  const repaired = metadata('reset-key', 20);
  const publication = hold<Event>();
  loadKeys.mockResolvedValue({
    pubkey: 'reset-key',
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 11,
    generatedLocally: true,
  });
  resolveMetadata.mockResolvedValue(stale);
  jest.mocked(publishEncryptionKeyAnnouncement).mockReturnValueOnce(publication.promise);

  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(publishEncryptionKeyAnnouncement).toHaveBeenCalledTimes(1);
  expect(publishEncryptionKeyAnnouncement).toHaveBeenCalledWith(
    expect.objectContaining({
      encryptionPubkey: 'reset-key',
      expectedPreviousEventId: stale.announcement!.id,
    }),
  );
  expect(dmService.init).not.toHaveBeenCalled();
  publication.resolve(repaired.announcement!);
  await flush();
  expect(useActiveAccount.getState().status).toBe('ready');
  expect(dmService.init).toHaveBeenCalledWith(expect.objectContaining({ metadata: repaired }));
});

it('does not replace an announcement based on a timestamp from a legacy key record', async () => {
  loadKeys.mockResolvedValue({
    pubkey: 'legacy-key',
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 11,
  });
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(useActiveAccount.getState().status).toBe('need_sync');
  expect(publishEncryptionKeyAnnouncement).not.toHaveBeenCalled();
});

it('rechecks the announcement if a remote rotation wins while recovery is signing', async () => {
  loadKeys.mockResolvedValue({
    pubkey: 'reset-key',
    key: { account: 'test-account', role: 'messaging' },
    createdAt: 11,
    generatedLocally: true,
  });
  resolveMetadata
    .mockResolvedValueOnce(metadata('old-key', 10))
    .mockResolvedValueOnce(metadata('remote-key', 12));
  jest
    .mocked(publishEncryptionKeyAnnouncement)
    .mockRejectedValueOnce(new ConfigurationChangedError());
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(resolveMetadata).toHaveBeenCalledTimes(2);
  expect(publishEncryptionKeyAnnouncement).toHaveBeenCalledTimes(1);
  expect(useActiveAccount.getState().status).toBe('need_sync');
  expect(dmService.init).not.toHaveBeenCalled();
});

it('does not request key sync when the announcement is a retained historical key', async () => {
  resolveMetadata.mockResolvedValue(metadata('retained-key'));
  jest.mocked(hasEncryptionKey).mockResolvedValue(true);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(hasEncryptionKey).toHaveBeenCalledWith('account', 'retained-key');
  expect(useActiveAccount.getState().status).toBe('ready');
  expect(dmService.init).toHaveBeenCalled();
});

it('does not reopen a signed-out account after its metadata query returns', async () => {
  const pending = hold<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  await useActiveAccount.getState().signOut();
  pending.resolve(metadata());
  await flush();
  expect(dmService.init).not.toHaveBeenCalled();
  expect(useActiveAccount.getState().activePubkey).toBeNull();
});

it('shows a newly generated account after local persistence while messaging starts asynchronously', async () => {
  jest
    .mocked(getAccount)
    .mockResolvedValue({ signerType: 'generated', localSetupPending: true } as never);
  const preparing = hold<MessagingMetadata>();
  const messaging = hold<void>();
  jest.mocked(initializeGeneratedAccount).mockReturnValueOnce(preparing.promise);
  jest.mocked(dmService.init).mockReturnValueOnce(messaging.promise);
  const signingIn = useActiveAccount.getState().setActive('account');
  await flush();
  expect(useActiveAccount.getState().status).toBe('loading');
  expect(resolveMetadata).not.toHaveBeenCalled();
  preparing.resolve(metadata());
  await signingIn;
  expect(useActiveAccount.getState()).toMatchObject({ status: 'ready', activePubkey: 'account' });
  let sendReady = false;
  const readiness = waitForMessagingSendReadiness('account').then(() => {
    sendReady = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(dmService.init).toHaveBeenCalledWith(
    expect.objectContaining({ metadata: metadata(), skipInitialHistory: true }),
  );
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(sendReady).toBe(false);
  expect(startEncryptionKeyRotationChecks).not.toHaveBeenCalled();
  messaging.resolve();
  await readiness;
  expect(sendReady).toBe(true);
  expect(startEncryptionKeyRotationChecks).toHaveBeenCalledWith('account', expect.any(AbortSignal));
});

it('resumes marked local setup before taking the existing-key fast path', async () => {
  jest
    .mocked(getAccount)
    .mockResolvedValue({ signerType: 'generated', localSetupPending: true } as never);
  jest.mocked(initializeGeneratedAccount).mockResolvedValueOnce(metadata());
  await useActiveAccount.getState().loadFromStorage();
  expect(initializeGeneratedAccount).toHaveBeenCalledTimes(1);
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(useActiveAccount.getState().status).toBe('ready');
  await new Promise((resolve) => setTimeout(resolve, 0));
});

it('still reconciles an established generated account remotely', async () => {
  jest
    .mocked(getAccount)
    .mockResolvedValue({ signerType: 'generated', localSetupPending: false } as never);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(initializeGeneratedAccount).not.toHaveBeenCalled();
  expect(resolveMetadata).toHaveBeenCalled();
});

it('does not use local creation setup for an imported account even if a marker is present', async () => {
  jest
    .mocked(getAccount)
    .mockResolvedValue({ signerType: 'nsec', localSetupPending: true } as never);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(initializeGeneratedAccount).not.toHaveBeenCalled();
  expect(resolveMetadata).toHaveBeenCalled();
});

it('keeps an imported account without a local key waiting for remote key discovery', async () => {
  loadKeys.mockResolvedValue(null);
  const remote = hold<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(remote.promise);
  const signingIn = useActiveAccount.getState().setActive('account');
  await flush();
  expect(useActiveAccount.getState().status).toBe('loading');
  expect(initializeGeneratedAccount).not.toHaveBeenCalled();
  remote.resolve(metadata('remote-key'));
  await signingIn;
  expect(useActiveAccount.getState().status).toBe('need_sync');
  expect(useActiveAccount.getState().syncKeyUpdated).toBe(false);
  expect(dmService.init).not.toHaveBeenCalled();
});

it('does not reopen or replace a signed-out session when local setup finishes or rejects', async () => {
  jest
    .mocked(getAccount)
    .mockResolvedValue({ signerType: 'generated', localSetupPending: true } as never);
  const preparing = hold<MessagingMetadata>();
  jest.mocked(initializeGeneratedAccount).mockReturnValueOnce(preparing.promise);
  const signingIn = useActiveAccount.getState().setActive('account');
  await flush();
  await useActiveAccount.getState().signOut();
  preparing.resolve(metadata());
  await signingIn;
  expect(useActiveAccount.getState()).toMatchObject({
    status: 'ready',
    activePubkey: null,
    error: null,
  });
  expect(dmService.init).not.toHaveBeenCalled();
});

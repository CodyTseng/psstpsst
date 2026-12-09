import type { Event } from 'nostr-tools';

import { useActiveAccount } from '../active-account.store';
import { dmService } from '@/services/dm/dm.service';
import { resolveMessagingMetadata, type MessagingMetadata } from '@/services/dm/messaging-metadata';
import { initializeGeneratedAccount } from '@/services/account/generated-account-setup';
import { getAccount } from '@/services/account/account.service';
import { loadEncryptionKeypair, hasEncryptionKey } from '@/services/dm/encryption-key.service';
import { waitForMessagingSendReadiness } from '@/services/dm/messaging-send-readiness';
import { startEncryptionKeyRotationChecks } from '@/services/dm/encryption-key-rotation.service';
jest.mock('@/services/signer/signer-sessions', () => ({ endAccountSignerSession: jest.fn(async () => {}) }));

jest.mock('@/services/account/generated-account-setup', () => ({ initializeGeneratedAccount: jest.fn() }));
jest.mock('@/services/notifications/push-registration.service', () => ({ pushRegistrationService: { reconcile: jest.fn() } }));
jest.mock('@/services/relay/configuration-publish.service', () => ({ configurationPublisher: { start: jest.fn(), stop: jest.fn() } }));
jest.mock('@/services/account/account.service', () => ({
  getAccount: jest.fn(async () => ({ signerType: 'nsec', signerPayload: '', localSetupPending: false })),
  getActiveAccountPubkey: async () => 'account',
  migrateNip46BunkerSecrets: jest.fn(), setAccountEncryptionPubkey: jest.fn(),
  clearActiveAccountPubkey: jest.fn(), setActiveAccountPubkey: jest.fn(),
}));
jest.mock('@/services/dm/dm.service', () => ({ dmService: { init: jest.fn(), destroy: jest.fn(), expireDisappearingMessages: jest.fn(async () => null) } }));
jest.mock('@/services/dm/encryption-key-rotation.service', () => ({ startEncryptionKeyRotationChecks: jest.fn() }));
jest.mock('@/services/relay/relay-pool', () => ({ relayPool: { destroy: jest.fn() } }));
jest.mock('@/services/relay/relay-list.service', () => ({
  loadAccountDmRelays: async () => ['wss://fresh.example'],
  ownKeyAnnouncementRelays: async () => [],
}));
jest.mock('@/services/signer/signer-factory', () => ({ createSigner: async () => ({ signEvent: jest.fn() }) }));
jest.mock('@/services/dm/messaging-metadata', () => ({
  resolveMessagingMetadata: jest.fn(), MessagingKeySyncRequiredError: class extends Error {},
  MessagingMetadataUnavailableError: class extends Error {},
}));
jest.mock('@/services/dm/encryption-key.service', () => ({
  loadEncryptionKeypair: jest.fn(), hasEncryptionKey: jest.fn(async () => false), publishEncryptionKeyAnnouncement: jest.fn(),
  getEncryptionPubkeyFromEvent: (event: Event) => event.tags[0][1],
}));

function metadata(key = 'old-key'): MessagingMetadata {
  return {
    accountPubkey: 'account', dmRelays: ['wss://fresh.example'], announcementRelays: [],
    announcement: { tags: [['n', key]] } as Event,
  };
}
const resolveMetadata = jest.mocked(resolveMessagingMetadata);
const loadKeys = jest.mocked(loadEncryptionKeypair);
function hold<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
async function flush() { for (let i = 0; i < 50; i++) await Promise.resolve(); }

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(hasEncryptionKey).mockResolvedValue(false);
  jest.mocked(getAccount).mockResolvedValue({ signerType: 'nsec', signerPayload: '', localSetupPending: false } as never);
  jest.mocked(initializeGeneratedAccount).mockReset();
  jest.mocked(dmService.init).mockReset();
  useActiveAccount.setState({ activePubkey: null, status: 'idle', syncTargetPubkey: null, error: null });
  loadKeys.mockResolvedValue({ pubkey: 'old-key', key: { account: 'test-account', role: 'messaging' }, createdAt: 1 });
  resolveMetadata.mockResolvedValue(metadata());
});
afterEach(async () => { await useActiveAccount.getState().signOut(); });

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

it('shows local history while awaiting metadata but does not initialize receiving', async () => {
  const pending = hold<MessagingMetadata>();
  resolveMetadata.mockReturnValueOnce(pending.promise);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(useActiveAccount.getState().status).toBe('ready');
  expect(dmService.init).not.toHaveBeenCalled();
  pending.resolve(metadata());
  await flush();
  expect(dmService.init).toHaveBeenCalledWith(expect.objectContaining({
    accountPubkey: 'account', dmRelays: ['wss://fresh.example'], metadata: metadata(),
  }));
});

it('waits for key transfer, rechecks metadata, and initializes only with the new key', async () => {
  resolveMetadata.mockResolvedValue(metadata('new-key'));
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(useActiveAccount.getState().status).toBe('need_sync');
  expect(useActiveAccount.getState().syncKeyUpdated).toBe(true);
  expect(dmService.init).not.toHaveBeenCalled();
  loadKeys.mockResolvedValue({ pubkey: 'new-key', key: { account: 'test-account', role: 'messaging' }, createdAt: 2 });
  await useActiveAccount.getState().completeSync();
  expect(resolveMetadata).toHaveBeenCalledTimes(2);
  expect(dmService.init).toHaveBeenCalledTimes(1);
  expect(useActiveAccount.getState().status).toBe('ready');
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
  jest.mocked(getAccount).mockResolvedValue({ signerType: 'generated', localSetupPending: true } as never);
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
  const readiness = waitForMessagingSendReadiness('account').then(() => { sendReady = true; });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(dmService.init).toHaveBeenCalledWith(expect.objectContaining({ metadata: metadata(), skipInitialHistory: true }));
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(sendReady).toBe(false);
  expect(startEncryptionKeyRotationChecks).not.toHaveBeenCalled();
  messaging.resolve();
  await readiness;
  expect(sendReady).toBe(true);
  expect(startEncryptionKeyRotationChecks).toHaveBeenCalledWith('account', expect.any(AbortSignal));
});

it('resumes marked local setup before taking the existing-key fast path', async () => {
  jest.mocked(getAccount).mockResolvedValue({ signerType: 'generated', localSetupPending: true } as never);
  jest.mocked(initializeGeneratedAccount).mockResolvedValueOnce(metadata());
  await useActiveAccount.getState().loadFromStorage();
  expect(initializeGeneratedAccount).toHaveBeenCalledTimes(1);
  expect(resolveMetadata).not.toHaveBeenCalled();
  expect(useActiveAccount.getState().status).toBe('ready');
  await new Promise((resolve) => setTimeout(resolve, 0));
});

it('still reconciles an established generated account remotely', async () => {
  jest.mocked(getAccount).mockResolvedValue({ signerType: 'generated', localSetupPending: false } as never);
  await useActiveAccount.getState().loadFromStorage();
  await flush();
  expect(initializeGeneratedAccount).not.toHaveBeenCalled();
  expect(resolveMetadata).toHaveBeenCalled();
});

it('does not use local creation setup for an imported account even if a marker is present', async () => {
  jest.mocked(getAccount).mockResolvedValue({ signerType: 'nsec', localSetupPending: true } as never);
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
  jest.mocked(getAccount).mockResolvedValue({ signerType: 'generated', localSetupPending: true } as never);
  const preparing = hold<MessagingMetadata>();
  jest.mocked(initializeGeneratedAccount).mockReturnValueOnce(preparing.promise);
  const signingIn = useActiveAccount.getState().setActive('account');
  await flush();
  await useActiveAccount.getState().signOut();
  preparing.resolve(metadata());
  await signingIn;
  expect(useActiveAccount.getState()).toMatchObject({ status: 'ready', activePubkey: null, error: null });
  expect(dmService.init).not.toHaveBeenCalled();
});

import { signerClientMetadata } from '../client-metadata';
import { vaultAccess } from '@/platform/vault-access';
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  nip44,
  verifyEvent,
  type Event,
} from 'nostr-tools';
import { DISCOVERY_RELAYS, normalizeRelayUrl } from '@/lib/nostr/relay-url';
// eslint-disable-next-line no-restricted-imports -- Integration tests run the trusted backend in place of the native bridge.
import { LocalKeyVault } from '@/platform/vault/local-vault';
import type { VaultCommand } from '@/platform/ports/key-vault';
import { loginWithBunker, startNostrConnect } from '../nip46-connect.service';
import { NIP46_PAIRING_TIMEOUT_MS } from '../nip46-timeout';
import { createVaultRemoteSigner } from '../vault-remote-signer';
import { nip46RelayPool } from '../nip46-relay-pool';
jest.mock('@/platform/vault-access', () => ({
  vaultAccess: jest.requireMock('@/platform').platform.keyVault,
}));

const mockState: {
  vault: LocalKeyVault;
  bunker: Uint8Array;
  account: string;
  listener?: (event: Event) => void;
  stalled: boolean;
  rejected: boolean;
  requests: string[];
  connectParams: string[];
  commands: VaultCommand[];
  listeners: Map<string, (event: Event) => void>;
} = {} as never;

jest.mock('@/platform', () => ({
  platform: {
    deviceCrypto: { randomUUID: jest.fn(async () => String(Math.random())) },
    urlOpener: { openExternalUrl: jest.fn(async () => {}) },
    keyVault: {
      execute: jest.fn((command: VaultCommand) => {
        mockState.commands.push(command);
        return mockState.vault.execute(command);
      }),
    },
  },
}));
jest.mock('../../account/account.service', () => ({
  addRemoteAccount: async (session: string) => {
    const paired = (await mockState.vault.execute({ method: 'commitBunkerPairing', session })) as {
      pubkey: string;
    };
    return { pubkey: paired.pubkey };
  },
}));
jest.mock('@/i18n/core', () => ({ __esModule: true, default: { language: 'en' } }));
jest.mock('../../relay/managed-relay-pool', () => ({
  ManagedRelayPool: jest.fn(() => ({
    subscribe: (options: { filter: { '#p': string[] }; onEvent(event: Event): void }) => {
      const recipient = options.filter['#p'][0];
      mockState.listeners.set(recipient, options.onEvent);
      mockState.listener = options.onEvent;
      return () => {
        mockState.listeners.delete(recipient);
        mockState.listener = undefined;
      };
    },
    underlyingPool: {
      publish: (_relays: string[], event: Event) => {
        const tools = jest.requireActual('nostr-tools') as typeof import('nostr-tools');
        if (!tools.verifyEvent(event)) throw new Error('Invalid pairing signature');
        const conversation = tools.nip44.v2.utils.getConversationKey(
          mockState.bunker,
          event.pubkey,
        );
        const request = JSON.parse(tools.nip44.v2.decrypt(event.content, conversation));
        mockState.requests.push(request.method);
        if (request.method === 'connect') mockState.connectParams = request.params;
        if (!mockState.stalled) {
          const result = request.method === 'connect' ? 'ack' : mockState.account;
          const response = tools.finalizeEvent(
            {
              kind: 24133,
              created_at: 1,
              tags: [['p', event.pubkey]],
              content: tools.nip44.v2.encrypt(
                JSON.stringify(
                  mockState.rejected
                    ? { id: request.id, error: 'denied' }
                    : { id: request.id, result },
                ),
                conversation,
              ),
            },
            mockState.bunker,
          );
          void Promise.resolve().then(() => mockState.listeners.get(event.pubkey)?.(response));
        }
        return [Promise.resolve('ok')];
      },
    },
    forgetIdleRelays: jest.fn(),
    destroy: jest.fn(),
  })),
}));

beforeEach(() => {
  const storage = new Map<string, string>();
  mockState.vault = new LocalKeyVault({
    getItem: async (key) => storage.get(key) ?? null,
    setItem: async (key, value) => {
      storage.set(key, value);
    },
    deleteItem: async (key) => {
      storage.delete(key);
    },
  });
  mockState.bunker = generateSecretKey();
  mockState.account = getPublicKey(generateSecretKey());
  mockState.listener = undefined;
  mockState.stalled = false;
  mockState.rejected = false;
  mockState.requests = [];
  mockState.connectParams = [];
  mockState.commands = [];
  mockState.listeners = new Map();
  jest.clearAllMocks();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('bunker URI login completes the sealed handshake and retains the generated client', async () => {
  expect(
    await loginWithBunker(
      `bunker://${getPublicKey(mockState.bunker)}?relay=wss%3A%2F%2Frelay.example%2F&secret=credential`,
    ),
  ).toEqual({ pubkey: mockState.account });
  expect(mockState.requests).toEqual(['connect', 'get_public_key']);
  expect(mockState.commands.some((command) => command.method === 'cancelBunkerPairing')).toBe(true);
  expect(mockState.connectParams.slice(0, 3)).toEqual([
    getPublicKey(mockState.bunker),
    'credential',
    '',
  ]);
  expect(JSON.parse(mockState.connectParams[3])).toEqual(signerClientMetadata());
  const client = await mockState.vault.execute({
    method: 'publicKey',
    key: { account: mockState.account, role: 'nip46-client' },
  });
  expect(client).toMatch(/^[0-9a-f]{64}$/);
});

test('reverse pairing subscribes before exposing the invitation and verifies discovery before connecting', async () => {
  const session = await startNostrConnect({
    relays: ['wss://relay.example/'],
    clientName: '  My phone + 中文  ',
  });
  expect(mockState.listener).toBeDefined();
  expect(mockState.requests).toEqual([]);
  const uri = new URL(session.uri);
  expect(uri.searchParams.getAll('relay')).toEqual(['wss://relay.example/']);
  const metadata = signerClientMetadata('My phone + 中文');
  expect(session.uri).not.toContain('+');
  const rawName = session.uri
    .split('?')[1]
    .split('&')
    .find((value) => value.startsWith('name='))!
    .slice(5);
  expect(decodeURIComponent(rawName)).toBe(metadata.name);
  expect(uri.searchParams.has('url')).toBe(false);
  for (const [key, value] of Object.entries(metadata))
    expect(uri.searchParams.get(key)).toBe(value);
  const discovery = finalizeEvent(
    {
      kind: 24133,
      created_at: 1,
      tags: [['p', uri.hostname]],
      content: nip44.v2.encrypt(
        JSON.stringify({ id: 'discovery', result: uri.searchParams.get('secret') }),
        nip44.v2.utils.getConversationKey(mockState.bunker, uri.hostname),
      ),
    },
    mockState.bunker,
  );
  expect(verifyEvent(discovery)).toBe(true);
  mockState.listener!(discovery);
  expect(await session.waitForConnection()).toEqual({ pubkey: mockState.account });
  expect(mockState.connectParams[2]).toBe('');
  expect(JSON.parse(mockState.connectParams[3])).toEqual(metadata);
  expect(mockState.requests).toEqual(['connect', 'get_public_key']);
});

test('a default invitation uses profile discovery relays and releases them on cancellation', async () => {
  const subscribe = jest.spyOn(nip46RelayPool, 'subscribe');
  const session = await startNostrConnect();
  session.cancel();
  await expect(session.waitForConnection()).rejects.toThrow('session ended');
  const relays = DISCOVERY_RELAYS.map(normalizeRelayUrl);
  expect(new URL(session.uri).searchParams.getAll('relay')).toEqual(relays);
  expect(subscribe).toHaveBeenCalledWith(expect.objectContaining({ relays }));
  expect(mockState.listener).toBeUndefined();
  const cancellation = mockState.commands.find(
    (command) => command.method === 'cancelBunkerPairing',
  )!;
  if (cancellation.method !== 'cancelBunkerPairing') throw new Error('Missing cancellation');
  await expect(
    vaultAccess.execute({ method: 'commitBunkerPairing', session: cancellation.session }),
  ).rejects.toThrow();
});

test('a rejected pairing fails immediately and clears its session', async () => {
  mockState.rejected = true;
  await expect(
    loginWithBunker(
      `bunker://${getPublicKey(mockState.bunker)}?relay=wss%3A%2F%2Frelay.example%2F`,
    ),
  ).rejects.toThrow('Bunker rejected pairing');
  expect(mockState.listener).toBeUndefined();
  expect(mockState.requests).toEqual(['connect']);
});

test('an unanswered reverse invitation times out and releases its session', async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  const session = await startNostrConnect();
  const rejected = expect(session.waitForConnection()).rejects.toThrow('timed out');
  await jest.advanceTimersByTimeAsync(NIP46_PAIRING_TIMEOUT_MS);
  await rejected;
  expect(mockState.listener).toBeUndefined();
  expect(mockState.commands.some((command) => command.method === 'cancelBunkerPairing')).toBe(true);
});

test('closing pairing or a signer preserves other sessions on the shared transport', async () => {
  const relays = ['wss://relay.example/'];
  const peer = getPublicKey(mockState.bunker);
  await loginWithBunker(`bunker://${peer}?relay=${encodeURIComponent(relays[0])}`);
  const remote = createVaultRemoteSigner(mockState.account, { pubkey: peer, relays, secret: null });
  let invitation: Awaited<ReturnType<typeof startNostrConnect>> | undefined;
  try {
    expect(await remote.getPublicKey()).toBe(mockState.account);
    invitation = await startNostrConnect({ relays });
    expect(mockState.listeners.size).toBe(2);
    invitation.cancel();
    await expect(invitation.waitForConnection()).rejects.toThrow('session ended');
    expect(mockState.listeners.size).toBe(1);
    expect(await remote.getPublicKey()).toBe(mockState.account);

    invitation = await startNostrConnect({ relays });
    await remote.destroy?.();
    expect(mockState.listeners.size).toBe(1);
    expect(nip46RelayPool.destroy).not.toHaveBeenCalled();
    const uri = new URL(invitation.uri);
    const discovery = finalizeEvent(
      {
        kind: 24133,
        created_at: 1,
        tags: [['p', uri.hostname]],
        content: nip44.v2.encrypt(
          JSON.stringify({ id: 'discovery', result: uri.searchParams.get('secret') }),
          nip44.v2.utils.getConversationKey(mockState.bunker, uri.hostname),
        ),
      },
      mockState.bunker,
    );
    mockState.listeners.get(uri.hostname)!(discovery);
    await expect(invitation.waitForConnection()).resolves.toEqual({ pubkey: mockState.account });
    expect(mockState.listeners.size).toBe(0);
    expect(nip46RelayPool.destroy).not.toHaveBeenCalled();
  } finally {
    invitation?.cancel();
    await remote.destroy?.();
  }
});

test('bunker login sends a trimmed custom application name without changing the credential', async () => {
  await loginWithBunker(
    `bunker://${getPublicKey(mockState.bunker)}?relay=wss%3A%2F%2Frelay.example%2F&secret=credential`,
    '  My laptop  ',
  );
  expect(mockState.connectParams[1]).toBe('credential');
  expect(JSON.parse(mockState.connectParams[3])).toEqual(signerClientMetadata('My laptop'));
});

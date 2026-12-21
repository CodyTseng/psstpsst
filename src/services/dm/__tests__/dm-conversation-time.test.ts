import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Event } from 'nostr-tools';

import type { Rumor } from '@/db/schema';
import { platform } from '@/platform';
import { buildFileTags } from '@/lib/nostr/file-tags';
import { createChatArchiveManifest } from '../dm-backup-format';
import { relayPool } from '@/services/relay/relay-pool';
import { isGiftWrapProcessed } from '../sync-store';
import { buildRumor, unwrapGiftWrapForAccount } from '@/services/crypto/nip17-gift-wrap';
import { watchReactionPreviewWhileViewing } from '@/services/conversation/reaction-preview.service';
import { takeNotificationEvents } from '@/services/notifications/notification-events.service';

let mockDatabase: { sqlite: DatabaseSync; db: unknown } | undefined;

jest.mock('@/db/client', () => {
  if (mockDatabase) return mockDatabase;
  const { DatabaseSync } = jest.requireActual('node:sqlite');
  const { readFileSync, readdirSync } = jest.requireActual('node:fs');
  const { createAsyncDatabase } = jest.requireActual('@/platform/create-async-database');
  const schema = jest.requireActual('@/db/schema');
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const files = readdirSync(`${process.cwd()}/src/db/migrations`)
    .filter((name: string) => /^\d{4}_.+\.sql$/.test(name))
    .sort();
  for (const name of files) {
    const source = readFileSync(`${process.cwd()}/src/db/migrations/${name}`, 'utf8');
    for (const statement of source.split('--> statement-breakpoint')) {
      if (statement.trim()) sqlite.exec(statement);
    }
  }
  const execute = async (query: string, params: unknown[], method: string) => {
    const statement = sqlite.prepare(query);
    statement.setReturnArrays(true);
    if (method === 'run') {
      statement.run(...params);
      return { rows: [] };
    }
    return { rows: method === 'get' ? statement.get(...params) : statement.all(...params) };
  };
  let tail = Promise.resolve();
  const serialized = <T>(task: () => Promise<T>): Promise<T> => {
    const result = tail.then(task);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  };
  const executor = {
    execute: (query: string, params: unknown[], method: string) =>
      serialized(() => execute(query, params, method)),
    transaction: (task: (tx: unknown) => Promise<unknown>) =>
      serialized(async () => {
        sqlite.exec('BEGIN');
        try {
          const result = await task({ execute });
          sqlite.exec('COMMIT');
          return result;
        } catch (error) {
          sqlite.exec('ROLLBACK');
          throw error;
        }
      }),
  };
  mockDatabase = { sqlite, db: createAsyncDatabase(executor, schema) };
  return mockDatabase;
});

let mockUserPresent = false;
const mockReturnListeners = new Set<() => void>();
type DatabaseListener = (event: { external: boolean; tableName?: string }) => void;
const mockDatabaseListeners = new Set<DatabaseListener>();
const mockAppStateListeners = new Set<(state: string) => void>();
const mockArchiveMessages = new Map<string, string>();
jest.mock('../dm-backup-storage', () => ({
  BACKUP_CACHE_DIRECTORY_NAME: 'archives',
  persistLatestAccountArchive: jest.fn(),
}));
jest.mock('@/platform', () => ({
  platform: {
    database: {
      addChangeListener: (listener: DatabaseListener) => {
        mockDatabaseListeners.add(listener);
        return () => mockDatabaseListeners.delete(listener);
      },
      rawQuery: async (query: string, params: string[]) =>
        mockDatabase!.sqlite.prepare(query).all(...params),
      rawQueryEach: (query: string, params: string[]) =>
        mockDatabase!.sqlite.prepare(query).iterate(...params),
    },
    localization: { preferredLanguageTag: () => 'en' },
    deviceCrypto: { randomUUID: async () => 'test' },
    fileSystem: {
      cacheDirectoryUri: async () => 'file:///cache/',
      documentDirectoryUri: async () => 'file:///documents/',
      availableDiskSpace: async () => Number.MAX_SAFE_INTEGER,
      openReadHandle: jest.fn(),
      listDirectory: jest.fn(),
      delete: jest.fn(),
      copy: jest.fn(),
      readText: jest.fn(),
      makeDirectory: jest.fn(),
      openWriteHandle: async (uri: string) => ({
        writeBytes: async (bytes: Uint8Array) =>
          mockArchiveMessages.set(uri, new TextDecoder().decode(bytes)),
        close: jest.fn(),
      }),
      stat: async () => ({ exists: false }),
      writeText: jest.fn(),
    },
    zipArchive: {
      isAvailable: async () => true,
      getUncompressedSize: async () => 1024,
      unzip: jest.fn(),
      addProgressListener: () => ({ remove: jest.fn() }),
      zip: jest.fn(),
    },
    appState: {
      currentState: () => (mockUserPresent ? 'active' : 'background'),
      addChangeListener: (listener: (state: string) => void) => {
        mockAppStateListeners.add(listener);
        return () => mockAppStateListeners.delete(listener);
      },
    },
    notifications: {
      shouldNotifyNow: () => !mockUserPresent,
      addUserReturnedListener: (listener: () => void) => {
        mockReturnListeners.add(listener);
        return () => mockReturnListeners.delete(listener);
      },
    },
  },
}));
jest.mock('@/services/conversation/message-tail-cache', () => ({
  mergeStoredMessageIntoTail: jest.fn(),
  emitConversationHistoryDeletion: jest.fn(),
  emitMessageDeletion: jest.fn(),
  emitMessageDeadlines: jest.fn(),
}));
jest.mock('@/services/crypto/nip17-gift-wrap', () => ({
  KIND_CHAT: 14,
  KIND_FILE: 15,
  KIND_REACTION: 7,
  KIND_MESSAGE_DELETION: 5,
  createGiftWrappedMessage: jest.fn(async ({ recipientIdentityPubkey: recipient }) => ({
    giftWrap: {
      id: jest.requireActual('node:crypto').randomUUID(),
      kind: 1059,
      tags: [['p', recipient]],
    },
  })),
  unwrapGiftWrapForAccount: jest.fn(),
  buildRumor: (template: Omit<Rumor, 'id' | 'pubkey'>, pubkey: string) => {
    const rumor = { ...template, pubkey };
    return { ...rumor, id: jest.requireActual('nostr-tools').getEventHash(rumor) };
  },
}));
jest.mock('@/services/account/account.service', () => ({}));
jest.mock('@/services/files/media-index.service', () => ({
  recordAttachmentMedia: jest.fn(),
  recordEmbeddedMedia: jest.fn(),
}));
jest.mock('@/services/files/file-attachment.service', () => ({
  deleteConversationAttachments: jest.fn(async () => {}),
}));
jest.mock('@/services/relay/relay-list.service', () => ({}));
jest.mock('@/services/relay/relay-pool', () => ({ relayPool: { publishEvent: jest.fn() } }));
jest.mock('@/services/self-events/self-event-stream.service', () => ({}));
jest.mock('@/services/dm/encryption-key-watcher', () => ({}));
jest.mock('@/services/dm/encryption-key.service', () => ({}));
jest.mock('@/services/dm/notification-poll', () => ({}));
jest.mock('@/services/dm/messaging-metadata', () => ({}));
jest.mock('@/services/dm/relay-message-outbox', () => ({
  relayMessageOutbox: { wake: jest.fn() },
}));
jest.mock('@/services/dm/observed-peer-key.service', () => ({
  observedPeerKeyService: { rememberVerifiedSealKey: jest.fn() },
}));
jest.mock('@/services/dm/peer-encryption-key.service', () => ({
  resolvePeerMessagingMetadata: async () => ({
    encryptionPubkey: 'peer-key',
    dmRelays: ['wss://peer.example/'],
  }),
}));
jest.mock('@/services/group/group-receive.service', () => ({}));
jest.mock('@/services/group/group.service', () => ({}));
jest.mock('@/services/proximity/proximity.service', () => ({}));

// eslint-disable-next-line @typescript-eslint/no-require-imports -- load after database mock
const { dmService, DmService } = require('../dm.service') as typeof import('../dm.service');
const { exportAccountArchive, importAccountArchive } =
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- load after database mock
  require('../dm-backup.service') as typeof import('../dm-backup.service');
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Jest runs these modules as CommonJS
const { parseBackupRumor } = require('../dm-backup-format') as typeof import('../dm-backup-format');
type Intake = 'live' | 'recovery' | 'history' | 'archive' | 'local';
const receiver = dmService as unknown as {
  storeRumor(
    rumor: Rumor,
    account: string,
    relays: undefined,
    profile: undefined,
    options: { intake: Intake },
  ): Promise<boolean>;
};
const ACCOUNT = 'a'.repeat(64);
const PEER = 'b'.repeat(64);

function hasEvent(message: Rumor, account = ACCOUNT): boolean {
  return !!mockDatabase!.sqlite
    .prepare('SELECT id FROM notification_events WHERE account_pubkey = ? AND message_id = ?')
    .get(account, message.id!);
}

beforeAll(() => {
  mockDatabase!.sqlite.exec(
    "INSERT INTO device_preferences (key,value,updated_at) VALUES ('notifications.enabled','1',1)",
  );
  mockDatabase!.sqlite
    .prepare(
      "INSERT INTO accounts (pubkey, signer_type, added_at, sort_order) VALUES (?, 'nsec', 1, 0)",
    )
    .run(ACCOUNT);
});
afterAll(() => mockDatabase?.sqlite.close());

it('replaces creation time with the first message time even when the message is older', async () => {
  const peer = 'c'.repeat(64);
  mockDatabase!.sqlite
    .prepare(
      `
    INSERT INTO conversations (
      account_pubkey, conversation_key, created_at, created_order_at, updated_at, updated_order_at
    ) VALUES (?, ?, 900, 900789, 900, 900789)
  `,
    )
    .run(ACCOUNT, peer);
  expect(
    await receiver.storeRumor(
      {
        id: '7'.repeat(64),
        pubkey: peer,
        kind: 14,
        created_at: 100,
        content: 'first',
        tags: [
          ['p', ACCOUNT],
          ['ms', '123'],
        ],
      } as Rumor,
      ACCOUNT,
      undefined,
      undefined,
      { intake: 'recovery' },
    ),
  ).toBe(true);
  expect(
    mockDatabase!.sqlite
      .prepare(
        `
    SELECT created_at, updated_at, updated_order_at, last_message_id
    FROM conversations WHERE account_pubkey = ? AND conversation_key = ?
  `,
      )
      .get(ACCOUNT, peer),
  ).toEqual({
    created_at: 900,
    updated_at: 100,
    updated_order_at: 100123,
    last_message_id: '7'.repeat(64),
  });
});

it('updates time only with the newest non-reaction message across all intake paths', async () => {
  const receive = (id: string, at: number, intake: Intake, kind = 14) =>
    receiver.storeRumor(
      {
        id: id.repeat(64),
        pubkey: PEER,
        kind,
        created_at: at,
        content: kind === 7 ? '+' : 'hello',
        tags: [
          ['p', ACCOUNT],
          ['ms', '123'],
        ],
      } as Rumor,
      ACCOUNT,
      undefined,
      undefined,
      { intake },
    );
  const assertTime = (id: string, at: number) => {
    expect(
      mockDatabase!.sqlite
        .prepare(
          `
      SELECT updated_at, updated_order_at, last_message_id, last_message_at, last_message_order_at
      FROM conversations WHERE account_pubkey = ? AND conversation_key = ?
    `,
        )
        .get(ACCOUNT, PEER),
    ).toEqual({
      updated_at: at,
      updated_order_at: at * 1000 + 123,
      last_message_id: id.repeat(64),
      last_message_at: at,
      last_message_order_at: at * 1000 + 123,
    });
  };
  expect(await receive('1', 100, 'live')).toBe(true);
  assertTime('1', 100);
  expect(await receive('2', 90, 'recovery')).toBe(true);
  assertTime('1', 100);
  expect(await receive('3', 200, 'live', 7)).toBe(true);
  assertTime('1', 100);
  expect(await receive('4', 300, 'history')).toBe(true);
  assertTime('4', 300);
  expect(await receive('5', 400, 'archive')).toBe(true);
  assertTime('5', 400);
  expect(await receive('6', 500, 'local')).toBe(true);
  assertTime('6', 500);
  expect(await receive('6', 500, 'live')).toBe(false);
  assertTime('6', 500);
});

it('marks only the creating receive transaction across batches and receiver restarts', async () => {
  const peer = 'e'.repeat(64);
  const make = (id: string, at: number) =>
    ({
      id: id.repeat(64),
      pubkey: peer,
      kind: 14,
      created_at: at,
      content: 'request',
      tags: [['p', ACCOUNT]],
    }) as Rumor;
  const first = make('a', 100);
  const later = make('b', 101);
  await receiver.storeRumor(first, ACCOUNT, undefined, undefined, { intake: 'recovery' });
  await receiver.storeRumor(later, ACCOUNT, undefined, undefined, { intake: 'recovery' });
  expect(hasEvent(first, ACCOUNT)).toBe(true);
  expect(hasEvent(later, ACCOUNT)).toBe(false);
  expect(hasEvent(first, 'other-account')).toBe(false);
  const replay = make('a', 100);
  expect(await receiver.storeRumor(replay, ACCOUNT, undefined, undefined, { intake: 'live' })).toBe(
    false,
  );
  expect(hasEvent(replay, ACCOUNT)).toBe(true);
  // A new service instance still sees the existing request in SQLite.
  const restarted = new (dmService.constructor as new () => typeof receiver)();
  const afterRestart = make('c', 102);
  await restarted.storeRumor(afterRestart, ACCOUNT, undefined, undefined, { intake: 'live' });
  expect(hasEvent(afterRestart, ACCOUNT)).toBe(false);
});

it('does not announce history imports or subsequent live messages as new requests', async () => {
  const peer = 'f'.repeat(64);
  for (const [id, intake] of [
    ['d', 'history'],
    ['e', 'live'],
  ] as const) {
    const message = {
      id: id.repeat(64),
      pubkey: peer,
      kind: 14,
      created_at: 200,
      content: 'history',
      tags: [['p', ACCOUNT]],
    } as Rumor;
    await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake });
    expect(hasEvent(message, ACCOUNT)).toBe(false);
  }
});

it('does not notify again when a read request gets another unread message', async () => {
  const peer = 'e'.repeat(64);
  mockDatabase!.sqlite
    .prepare(
      `UPDATE conversations SET unread_count = 0,
    last_read_order_at = 102000 WHERE account_pubkey = ? AND conversation_key = ?`,
    )
    .run(ACCOUNT, peer);
  const message = {
    id: 'f'.repeat(64),
    pubkey: peer,
    kind: 14,
    created_at: 103,
    content: 'again',
    tags: [['p', ACCOUNT]],
  } as Rumor;
  await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'live' });
  expect(hasEvent(message, ACCOUNT)).toBe(false);
});

it.each(['history', 'archive'] as const)(
  'keeps %s inserts in new and existing conversations ineligible for all arrival notifications',
  async (intake) => {
    const peer = intake === 'history' ? '7'.repeat(64) : '8'.repeat(64);
    for (let index = 0; index < 2; index++) {
      const message = {
        id: `${intake}-${index}`,
        pubkey: peer,
        kind: 14,
        created_at: 300 + index,
        content: 'historical',
        tags: [['p', ACCOUNT]],
      } as Rumor;
      await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake });
      expect(hasEvent(message, ACCOUNT)).toBe(false);
    }
  },
);

it('discards an unobserved request on deletion and keeps its archive restoration silent', async () => {
  jest.useFakeTimers();
  try {
    const peer = '9'.repeat(64);
    const now = Math.floor(Date.now() / 1000);
    const first = {
      id: 'delete-unobserved',
      pubkey: peer,
      kind: 14,
      created_at: now - 1,
      content: 'live',
      tags: [['p', ACCOUNT]],
    } as Rumor;
    await receiver.storeRumor(first, ACCOUNT, undefined, undefined, { intake: 'live' });
    expect(hasEvent(first)).toBe(true);
    const ahead = { ...first, id: 'sender-clock-ahead', created_at: now + 30 };
    await receiver.storeRumor(ahead, ACCOUNT, undefined, undefined, { intake: 'history' });
    const sqlite = mockDatabase!.sqlite;
    const stored = sqlite.prepare(
      'SELECT id FROM messages WHERE account_pubkey = ? AND conversation_key = ? ORDER BY id',
    );
    sqlite
      .prepare(
        `INSERT INTO relay_outbox_jobs (account_pubkey, message_id, scope, created_at)
      VALUES (?, ?, 'all_recipient_relays', ?)`,
      )
      .run(ACCOUNT, first.id, now);
    await dmService.deleteConversation(ACCOUNT, peer);
    expect(hasEvent(first)).toBe(false);
    expect(stored.all(ACCOUNT, peer)).toEqual([]);
    expect(
      sqlite
        .prepare('SELECT id FROM relay_outbox_jobs WHERE account_pubkey = ? AND message_id = ?')
        .get(ACCOUNT, first.id),
    ).toBeUndefined();
    expect(
      sqlite
        .prepare(
          'SELECT last_message_id, unread_count FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
        )
        .get(ACCOUNT, peer),
    ).toEqual({ last_message_id: null, unread_count: 0 });
    const atCutoff = {
      ...first,
      id: 'unseen-before-delete',
      created_at: now,
      tags: [
        ['p', ACCOUNT],
        ['ms', String(Date.now() % 1000)],
      ],
    };
    expect(
      await receiver.storeRumor(atCutoff, ACCOUNT, undefined, undefined, { intake: 'live' }),
    ).toBe(false);
    const historical = { ...first, id: 'archive-after-delete', created_at: now + 1 } as Rumor;
    await receiver.storeRumor(historical, ACCOUNT, undefined, undefined, { intake: 'archive' });
    expect(
      mockDatabase!.sqlite
        .prepare(
          'SELECT deleted FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
        )
        .get(ACCOUNT, peer),
    ).toEqual({ deleted: 0 });
    expect(hasEvent(historical, ACCOUNT)).toBe(false);
    for (const intake of ['live', 'recovery', 'history', 'archive'] as const) {
      expect(await receiver.storeRumor(first, ACCOUNT, undefined, undefined, { intake })).toBe(
        false,
      );
      expect(await receiver.storeRumor(ahead, ACCOUNT, undefined, undefined, { intake })).toBe(
        false,
      );
      expect(
        await receiver.storeRumor(
          { ...first, id: `delayed-${intake}` },
          ACCOUNT,
          undefined,
          undefined,
          { intake },
        ),
      ).toBe(false);
    }
    expect(stored.all(ACCOUNT, peer)).toEqual([{ id: historical.id }]);
  } finally {
    jest.useRealTimers();
  }
});

it('clears the history selected when deletion was requested and reopens with new arrivals', async () => {
  jest.useFakeTimers();
  try {
    const peer = 'a4'.repeat(32);
    const now = Math.floor(Date.now() / 1000);
    const chat = (id: string, second: number): Rumor => ({
      id,
      pubkey: peer,
      kind: 14,
      created_at: now + second,
      content: id,
      tags: [['p', ACCOUNT]],
    });
    const old = chat('old-before-countdown', -1);
    const clockAhead = chat('already-stored-future-message', 30);
    for (const rumor of [old, clockAhead]) {
      await receiver.storeRumor(rumor, ACCOUNT, undefined, undefined, { intake: 'history' });
    }
    const boundary = await dmService.captureConversationDeletion(ACCOUNT, peer);
    const fresh = chat('arrived-during-countdown', 1);
    await receiver.storeRumor(fresh, ACCOUNT, undefined, undefined, { intake: 'live' });
    const delayedOld = chat('late-old-during-countdown', -2);
    await receiver.storeRumor(delayedOld, ACCOUNT, undefined, undefined, { intake: 'live' });
    jest.advanceTimersByTime(5000);

    await expect(dmService.deleteConversation(ACCOUNT, peer, boundary)).resolves.toBe(
      boundary.orderAt,
    );

    const sqlite = mockDatabase!.sqlite;
    expect(
      sqlite
        .prepare('SELECT id FROM messages WHERE account_pubkey = ? AND conversation_key = ?')
        .all(ACCOUNT, peer),
    ).toEqual([{ id: fresh.id }]);
    expect(
      sqlite
        .prepare(
          'SELECT deleted, last_message_id, unread_count FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
        )
        .get(ACCOUNT, peer),
    ).toEqual({ deleted: 0, last_message_id: fresh.id, unread_count: 1 });
    expect(
      await receiver.storeRumor(clockAhead, ACCOUNT, undefined, undefined, { intake: 'live' }),
    ).toBe(false);
    expect(
      await receiver.storeRumor(delayedOld, ACCOUNT, undefined, undefined, { intake: 'history' }),
    ).toBe(false);
  } finally {
    jest.useRealTimers();
  }
});

it('restores archive blobs only when a kept message references their URL or content hash', async () => {
  const sqlite = mockDatabase!.sqlite;
  const peer = 'a1'.repeat(32);
  const archivePeer = 'a2'.repeat(32);
  const now = Math.floor(Date.now() / 1000);
  const existing = buildRumor(
    { kind: 14, content: 'to clear', created_at: now - 2, tags: [['p', ACCOUNT]] },
    peer,
  );
  await receiver.storeRumor(existing, ACCOUNT, undefined, undefined, { intake: 'history' });
  await dmService.deleteConversation(ACCOUNT, peer);
  const fixtures = ['old', 'shared', 'legacy'].map((name) => {
    const data = Buffer.from(name);
    return {
      url: `https://archive.example/${name}`,
      sha256: createHash('sha256').update(data).digest('hex'),
      mime: 'text/plain',
      size: data.length,
      data,
      name,
    };
  });
  const [old, shared, legacy] = fixtures;
  const file = (fixture: typeof old, author: string, time: number) =>
    buildRumor(
      {
        kind: 15,
        content: fixture.url,
        created_at: time,
        tags: [
          ['p', ACCOUNT],
          ...buildFileTags({
            url: fixture.url,
            mime: fixture.mime,
            decryptionKeyHex: '11'.repeat(32),
            decryptionNonceHex: '22'.repeat(12),
            cipherSha256Hex: '33'.repeat(32),
          }),
        ],
      },
      author,
    );
  const archivedRumors = [
    file(old, peer, now - 1),
    file(shared, peer, now - 1),
    file(legacy, archivePeer, now + 1),
  ];
  const media = jest.requireMock('@/services/files/media-index.service');
  media.recordAttachmentMedia.mockImplementationOnce(
    jest.requireActual('@/services/files/media-index.service').recordAttachmentMedia,
  );

  sqlite.exec(`INSERT INTO messages (account_pubkey, conversation_key, id, sender_pubkey, kind,
    content, created_at, order_at, tags, rumor) VALUES ('other-account', 'kept-chat', 'shared-id',
    'peer', 15, '', 1, 1000, '[]', '{}');
    INSERT INTO message_media (account_pubkey, message_id, conversation_key, url, source, media_kind, gallery, created_at, order_at)
    VALUES ('other-account', 'shared-id', 'kept-chat', 'https://another.example/shared', 'attachment', 'file', 0, 1, 1000);`);
  sqlite
    .prepare('INSERT INTO attachment_urls VALUES (?, ?)')
    .run('https://another.example/shared', shared.sha256);

  const root = 'file:///cache/archives/import-test/';
  const zip = 'file:///input.zip';
  const files = new Map<string, Buffer>([
    [zip, Buffer.from([0x50, 0x4b, 3, 4])],
    [
      `${root}manifest.json`,
      Buffer.from(
        JSON.stringify(
          createChatArchiveManifest({
            accountPubkey: ACCOUNT,
            messages: archivedRumors.length,
            proximityMessages: 0,
            proximityPeers: 0,
            proximityIdentities: 0,
            attachments: fixtures.length,
            attachmentBytes: fixtures.reduce((n, record) => n + record.size, 0),
          }),
        ),
      ),
    ],
    [
      `${root}messages.ndjson`,
      Buffer.from(archivedRumors.map((value) => JSON.stringify(value)).join('\n')),
    ],
    [
      `${root}attachments.ndjson`,
      Buffer.from(
        [...fixtures]
          .sort((a, b) => a.sha256.localeCompare(b.sha256))
          .map(({ url, sha256, mime, size }) => JSON.stringify({ url, sha256, mime, size }))
          .join('\n'),
      ),
    ],
    ...fixtures.map(({ sha256, data }): [string, Buffer] => [`${root}blobs/${sha256}`, data]),
  ]);
  const dirs = new Set([root, `${root}blobs/`]);
  const stat = jest.spyOn(platform.fileSystem, 'stat').mockImplementation(async (uri) => ({
    exists: files.has(uri) || dirs.has(uri),
    isDirectory: dirs.has(uri),
    size: files.get(uri)?.length ?? null,
    creationTime: null,
    modificationTime: null,
  }));
  jest
    .mocked(platform.fileSystem.readText)
    .mockImplementation(async (uri) => files.get(uri)!.toString());
  jest.mocked(platform.fileSystem.openReadHandle).mockImplementation(async (uri) => {
    const data = files.get(uri)!;
    let offset = 0;
    return {
      get offset() {
        return offset;
      },
      size: data.length,
      async close() {},
      async readBytes(count) {
        const bytes = data.subarray(offset, offset + count);
        offset += bytes.length;
        return bytes;
      },
    };
  });
  jest.mocked(platform.fileSystem.listDirectory).mockImplementation(async (uri) =>
    [...files.keys(), ...dirs].flatMap((path) => {
      const name = path.startsWith(uri) ? path.slice(uri.length).replace(/\/$/, '') : '';
      return name && !name.includes('/') ? [{ name, uri: path, isDirectory: dirs.has(path) }] : [];
    }),
  );
  const copy = jest.mocked(platform.fileSystem.copy).mockImplementation(async (from, to) => {
    files.set(to, files.get(from)!);
  });
  try {
    const result = await importAccountArchive(ACCOUNT, { uri: zip });
    expect(result?.messages).toEqual({ inserted: 1, existing: 2, invalid: 0 });
    expect(result?.attachments).toEqual({ restored: 2, invalid: 0 });
    expect(copy.mock.calls.map(([from]) => from).sort()).toEqual(
      [`${root}blobs/${legacy.sha256}`, `${root}blobs/${shared.sha256}`].sort(),
    );
    expect(
      sqlite.prepare('SELECT ox FROM attachment_urls WHERE url = ?').get(old.url),
    ).toBeUndefined();
    expect(
      sqlite.prepare('SELECT ox FROM attachment_urls WHERE url = ?').get(shared.url),
    ).toBeUndefined();
    expect(sqlite.prepare('SELECT ox FROM attachment_urls WHERE url = ?').get(legacy.url)).toEqual({
      ox: legacy.sha256,
    });
  } finally {
    stat.mockRestore();
    copy.mockReset();
  }
});

it.each(['live', 'archive'] as const)(
  'restores a deleted request on %s without another alert',
  async (intake) => {
    const peer = `deleted-${intake}`;
    const first = {
      id: `original-${intake}`,
      pubkey: peer,
      kind: 14,
      created_at: 100,
      content: 'first',
      tags: [['p', ACCOUNT]],
    } as Rumor;
    await receiver.storeRumor(first, ACCOUNT, undefined, undefined, { intake: 'live' });
    mockDatabase!.sqlite
      .prepare(
        'UPDATE conversations SET deleted = 1, has_replied = 0, unread_count = 0, last_read_order_at = 100000, deleted_order_at = 101000 WHERE conversation_key = ?',
      )
      .run(peer);
    mockDatabase!.sqlite
      .prepare('DELETE FROM notification_events WHERE conversation_key = ?')
      .run(peer);
    const restored = { ...first, id: `restored-${intake}`, created_at: 102 };
    await receiver.storeRumor(restored, ACCOUNT, undefined, undefined, { intake });
    expect(
      mockDatabase!.sqlite
        .prepare(
          'SELECT deleted, has_replied, unread_count FROM conversations WHERE conversation_key = ?',
        )
        .get(peer),
    ).toEqual({ deleted: 0, has_replied: 0, unread_count: 1 });
    expect(hasEvent(restored)).toBe(false);
  },
);

const TIMED_PEER = '2'.repeat(64);

function timedMessage(id: string, account = ACCOUNT): Rumor {
  return {
    id: id.padStart(64, '0'),
    pubkey: TIMED_PEER,
    kind: 14,
    created_at: Math.floor(Date.now() / 1000),
    content: 'private expiring text',
    tags: [
      ['p', account],
      ['disappear-after', '30'],
    ],
  };
}

function messageRow(id: string, account = ACCOUNT) {
  return mockDatabase!.sqlite
    .prepare(
      'SELECT deleted, content, tags, expires_at, rumor FROM messages WHERE account_pubkey = ? AND id = ?',
    )
    .get(account, id);
}

it('starts only on foreground visibility, keeps the deadline across service restarts and clears while offline', async () => {
  const message = timedMessage('3');
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
  try {
    await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'live' });
    expect(hasEvent(message)).toBe(true);
    expect(messageRow(message.id)).toMatchObject({ expires_at: null, content: message.content });
    expect(
      mockDatabase!.sqlite.prepare('SELECT 1 FROM message_fts WHERE id = ?').get(message.id),
    ).toBeUndefined();
    await dmService.markDisappearingMessagesSeen(ACCOUNT, TIMED_PEER, [message.id]);
    expect(messageRow(message.id)).toMatchObject({ expires_at: null });

    mockUserPresent = true;
    await dmService.markDisappearingMessagesSeen(ACCOUNT, TIMED_PEER, [message.id]);
    expect(messageRow(message.id)).toMatchObject({ expires_at: now + 30_000 });

    const reopened = new DmService();
    clock.mockReturnValue(now + 10_000);
    await reopened.markDisappearingMessagesSeen(ACCOUNT, TIMED_PEER, [message.id]);
    expect(await reopened.expireDisappearingMessages(ACCOUNT)).toBe(now + 30_000);

    mockUserPresent = false;
    clock.mockReturnValue(now + 30_001);
    await reopened.expireDisappearingMessages(ACCOUNT);
    expect(messageRow(message.id)).toMatchObject({
      deleted: 1,
      content: '',
      tags: '[]',
      expires_at: now + 30_000,
    });
    expect(JSON.parse(messageRow(message.id)?.rumor as string)).toMatchObject({
      content: '',
      tags: [],
    });
    expect(hasEvent(message)).toBe(false);
    expect(
      mockDatabase!.sqlite
        .prepare(
          `
      SELECT last_message_id, unread_count FROM conversations WHERE account_pubkey = ? AND conversation_key = ?
    `,
        )
        .get(ACCOUNT, TIMED_PEER),
    ).toEqual({ last_message_id: null, unread_count: 0 });
    const deletions = mockDatabase!.sqlite.prepare(
      'SELECT id FROM message_deletions WHERE rumor LIKE ?',
    );
    expect(deletions.get(`%${message.id}%`)).toBeUndefined();
    await reopened.expireDisappearingMessages(ACCOUNT);
    expect(deletions.get(`%${message.id}%`)).toBeUndefined();
    expect(
      await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'history' }),
    ).toBe(false);
    expect(messageRow(message.id)).toMatchObject({ deleted: 1, content: '' });
  } finally {
    mockUserPresent = false;
    clock.mockRestore();
  }
});

it('starts outgoing deadlines at creation and never persists body on late self-history intake', async () => {
  const message = {
    ...timedMessage('4'),
    pubkey: ACCOUNT,
    tags: [
      ['p', TIMED_PEER],
      ['disappear-after', '30'],
    ],
  };
  const fromHistory = {
    ...message,
    id: '5'.padStart(64, '0'),
    created_at: message.created_at - 60,
  };
  await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'local' });
  expect(messageRow(message.id)).toMatchObject({ expires_at: message.created_at * 1000 + 30_000 });
  expect(
    await receiver.storeRumor(fromHistory, ACCOUNT, undefined, undefined, { intake: 'history' }),
  ).toBe('hidden');
  expect(messageRow(fromHistory.id)).toMatchObject({ deleted: 1, content: '' });
});

it.each([false, true])(
  'restores a self deletion before its original (legacy tag: %s)',
  async (legacy) => {
    const message = timedMessage(legacy ? '16' : '6');
    const deletion: Rumor = {
      id: (legacy ? '17' : '7').padStart(64, '0'),
      pubkey: ACCOUNT,
      kind: 5,
      content: '',
      created_at: message.created_at,
      tags: [
        ['p', ACCOUNT],
        ['e', message.id],
        ['k', '14'],
      ],
    };
    if (legacy) deletion.tags.push(['disappearing']);
    const sync = new DmService();
    expect(await sync.importRumors(ACCOUNT, [deletion, deletion])).toEqual({
      inserted: 1,
      existing: 1,
      invalid: 0,
    });
    expect(messageRow(message.id)).toBeUndefined();
    expect(
      await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'history' }),
    ).toBe('hidden');
    expect(messageRow(message.id)).toMatchObject({ deleted: 1, content: '', tags: '[]' });
    expect(hasEvent(message)).toBe(false);
    expect(await sync.importRumors(ACCOUNT, [deletion])).toEqual({
      inserted: 0,
      existing: 1,
      invalid: 0,
    });
  },
);

it.each([true, false])(
  'hides a legacy timed deletion without reading unrelated messages (marker first: %s)',
  async (markerFirst) => {
    const peer = (markerFirst ? '83' : '84').repeat(32);
    const target = { ...timedMessage(markerFirst ? 'd701' : 'd702'), pubkey: peer };
    const earlier = {
      ...target,
      id: (markerFirst ? 'd703' : 'd704').padStart(64, '0'),
      created_at: target.created_at - 1,
      tags: [['p', ACCOUNT]],
      content: 'Still unread',
    };
    const marker = buildRumor(
      {
        kind: 5,
        content: '',
        created_at: target.created_at + 1,
        tags: [
          ['e', target.id],
          ['k', '14'],
          ['p', ACCOUNT],
          ['ms', '123'],
        ],
      },
      ACCOUNT,
    );
    const restore = () => dmService.importRumors(ACCOUNT, [parseBackupRumor(marker)!]);
    await receiver.storeRumor(earlier, ACCOUNT, undefined, undefined, { intake: 'live' });
    if (markerFirst) await restore();
    await receiver.storeRumor(target, ACCOUNT, undefined, undefined, { intake: 'history' });
    if (!markerFirst) await restore();
    expect(messageRow(target.id)?.deleted).toBe(1);
    expect(
      mockDatabase!.sqlite
        .prepare(
          'SELECT unread_count, last_read_order_at FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
        )
        .get(ACCOUNT, peer),
    ).toEqual({ unread_count: 1, last_read_order_at: null });
  },
);

it('preserves a user deletion of timed text through backup without changing the wire event', async () => {
  const account = '8c'.repeat(32);
  const message = timedMessage('d705', account);
  const sqlite = mockDatabase!.sqlite;
  sqlite
    .prepare(
      "INSERT INTO accounts (pubkey, signer_type, added_at, sort_order) VALUES (?, 'nsec', 1, 0)",
    )
    .run(account);
  await receiver.storeRumor(message, account, undefined, undefined, { intake: 'live' });
  await dmService.deleteMessage(account, message.id, false);
  mockArchiveMessages.clear();
  await exportAccountArchive(account, { includeAttachments: false });
  const [file] = mockArchiveMessages.values();
  const archived = parseBackupRumor(JSON.parse(file))!;
  expect(archived).toMatchObject({ archiveDeletionSource: 'user', kind: 5 });
  const { withoutDeletionSource } =
    jest.requireActual<typeof import('../message-deletions')>('../message-deletions');
  const wire = withoutDeletionSource(archived);
  expect(wire).not.toHaveProperty('archiveDeletionSource');
  expect(parseBackupRumor(wire)?.id).toBe(archived.id);

  for (const table of ['relay_outbox_jobs', 'message_deletions', 'messages', 'conversations']) {
    sqlite.prepare(`DELETE FROM ${table} WHERE account_pubkey = ?`).run(account);
  }
  await dmService.importRumors(account, [archived]);
  await receiver.storeRumor(message, account, undefined, undefined, { intake: 'history' });
  expect(messageRow(message.id, account)?.deleted).toBe(1);
  expect(
    sqlite
      .prepare(
        'SELECT last_read_message_id FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
      )
      .get(account, TIMED_PEER)?.last_read_message_id,
  ).toBe(archived.id);
});

it('exports a restorable self deletion when the original timed text was deleted by its author', async () => {
  const account = 'f'.repeat(64);
  const message = timedMessage('b', account);
  const sqlite = mockDatabase!.sqlite;
  sqlite
    .prepare(
      "INSERT INTO accounts (pubkey, signer_type, added_at, sort_order) VALUES (?, 'nsec', 1, 0)",
    )
    .run(account);
  const remoteDelete: Rumor = {
    id: 'c'.padStart(64, '0'),
    pubkey: TIMED_PEER,
    kind: 5,
    content: '',
    created_at: message.created_at,
    tags: [
      ['e', message.id],
      ['k', '14'],
      ['p', account],
    ],
  };
  await receiver.storeRumor(message, account, undefined, undefined, { intake: 'live' });
  expect(await dmService.importRumors(account, [remoteDelete])).toEqual({
    inserted: 1,
    existing: 0,
    invalid: 0,
  });
  expect(messageRow(message.id, account)).toMatchObject({ deleted: 1, content: '' });

  mockArchiveMessages.clear();
  expect(await exportAccountArchive(account, { includeAttachments: false })).toMatchObject({
    messages: 1,
  });
  const [file] = mockArchiveMessages.values();
  const marker = parseBackupRumor(JSON.parse(file))!;
  expect(marker).toMatchObject({ kind: 5, pubkey: account, content: '' });
  expect(marker.tags.filter(([tag]) => tag !== 'ms')).toEqual([
    ['e', message.id],
    ['k', '14'],
    ['p', account],
    ['archive', 'peer-deletion'],
  ]);

  sqlite
    .prepare('DELETE FROM messages WHERE account_pubkey = ? AND id = ?')
    .run(account, message.id);
  sqlite.prepare('DELETE FROM message_deletions WHERE account_pubkey = ?').run(account);
  expect(await dmService.importRumors(account, [marker])).toEqual({
    inserted: 1,
    existing: 0,
    invalid: 0,
  });

  mockArchiveMessages.clear();
  expect(await exportAccountArchive(account, { includeAttachments: false })).toMatchObject({
    messages: 1,
  });
  expect(JSON.parse([...mockArchiveMessages.values()][0])).toEqual(marker);

  expect(
    await receiver.storeRumor(message, account, undefined, undefined, { intake: 'history' }),
  ).toBe('hidden');
  expect(messageRow(message.id, account)).toMatchObject({ deleted: 1, content: '' });
  expect(
    sqlite
      .prepare(
        'SELECT last_read_order_at FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
      )
      .get(account, TIMED_PEER)?.last_read_order_at,
  ).toBeNull();
});

it.each([true, false])(
  'uses the same account-only deletion format for timed and ordinary messages (timed: %s)',
  async (timed) => {
    const message = timedMessage(timed ? '18' : '19');
    if (!timed) message.tags = [['p', ACCOUNT]];
    await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'live' });
    await dmService.deleteMessage(ACCOUNT, message.id, false);

    const sqlite = mockDatabase!.sqlite;
    const deletions = sqlite
      .prepare(
        `
    SELECT d.rumor FROM message_deletions d JOIN relay_outbox_jobs j
      ON j.message_id = d.id AND j.account_pubkey = d.account_pubkey
    WHERE d.account_pubkey = ? AND d.rumor LIKE ?
  `,
      )
      .all(ACCOUNT, `%${message.id}%`);
    expect(deletions).toHaveLength(1);
    const deletion = JSON.parse(deletions[0].rumor as string) as Rumor;
    expect(deletion.tags.filter(([tag]) => tag !== 'ms')).toEqual([
      ['e', message.id],
      ['k', '14'],
      ['p', ACCOUNT],
    ]);
    expect(messageRow(message.id)).toMatchObject({
      deleted: 1,
      content: timed ? '' : message.content,
    });
  },
);

it('snapshots the current chat timer into newly authored text, files and reactions', async () => {
  const peer = 'd'.repeat(64);
  const sqlite = mockDatabase!.sqlite;
  const send = (content: string) =>
    dmService.sendMessage({ accountPubkey: ACCOUNT, recipientPubkeys: [peer], content });
  const ordinary = await send('ordinary');
  sqlite
    .prepare(
      'UPDATE conversations SET disappear_after_seconds = 300 WHERE account_pubkey = ? AND conversation_key = ?',
    )
    .run(ACCOUNT, peer);
  const expiring = await send('timed');
  const file = await dmService.forwardMessage({
    accountPubkey: ACCOUNT,
    recipientPubkeys: [peer],
    kind: 15,
    content: 'https://example.com/file',
    contentTags: [],
  });
  const reaction = await dmService.sendReaction({
    accountPubkey: ACCOUNT,
    recipientPubkeys: [peer],
    targetMessageId: ordinary.rumorId,
    emoji: '👍',
  });
  sqlite
    .prepare(
      'UPDATE conversations SET disappear_after_seconds = NULL WHERE account_pubkey = ? AND conversation_key = ?',
    )
    .run(ACCOUNT, peer);
  const afterDisabled = await send('ordinary again');

  expect(messageRow(ordinary.rumorId)).toMatchObject({ expires_at: null });
  const expiringRow = messageRow(expiring.rumorId)!;
  const rumor = JSON.parse(expiringRow.rumor as string) as Rumor;
  expect(rumor.tags).toContainEqual(['expiration', String(rumor.created_at + 300)]);
  expect(rumor.tags.some(([key]) => key === 'disappear-after')).toBe(false);
  for (const id of [file.rumorId, reaction.rumorId]) {
    const row = messageRow(id)!;
    const outgoing = JSON.parse(row.rumor as string) as Rumor;
    expect(outgoing.tags).toContainEqual(['expiration', String(outgoing.created_at + 300)]);
    expect(row.expires_at).toBe((outgoing.created_at + 300) * 1000);
  }
  expect(messageRow(expiring.rumorId)?.expires_at).toBeGreaterThan(Date.now());
  expect(messageRow(afterDisabled.rumorId)).toMatchObject({ expires_at: null });
});

it('sweeps on foreground entry when suspended past the persisted deadline', async () => {
  const account = 'e'.repeat(64);
  const sqlite = mockDatabase!.sqlite;
  sqlite
    .prepare(
      "INSERT INTO accounts (pubkey, signer_type, added_at, sort_order) VALUES (?, 'nsec', 1, 0)",
    )
    .run(account);
  const message = timedMessage('a', account);
  await receiver.storeRumor(message, account, undefined, undefined, { intake: 'live' });
  const now = Date.now();
  sqlite
    .prepare('UPDATE messages SET expires_at = ? WHERE account_pubkey = ? AND id = ?')
    .run(now + 1000, account, message.id);
  const runtime = new DmService();
  jest.useFakeTimers({ now });
  const stop = runtime.watchDisappearingMessages(account);
  try {
    await jest.advanceTimersByTimeAsync(0);
    expect(messageRow(message.id, account)).toMatchObject({ deleted: 0, content: message.content });
    jest.setSystemTime(now + 5000);
    mockUserPresent = true;
    for (const listener of mockAppStateListeners) listener('active');
    await jest.advanceTimersByTimeAsync(0);
    expect(messageRow(message.id, account)).toMatchObject({ deleted: 1, content: '' });
  } finally {
    stop();
    mockUserPresent = false;
    jest.useRealTimers();
  }
});

it('keeps the original and deletion atomic if a cleanup write fails', async () => {
  const message = timedMessage('8');
  const sqlite = mockDatabase!.sqlite;
  await receiver.storeRumor(message, ACCOUNT, undefined, undefined, { intake: 'live' });
  sqlite
    .prepare('UPDATE messages SET expires_at = 1 WHERE account_pubkey = ? AND id = ?')
    .run(ACCOUNT, message.id);
  sqlite.exec(`CREATE TEMP TRIGGER fail_disappearing_cleanup AFTER UPDATE OF deleted ON messages
    BEGIN SELECT raise(ABORT, 'simulated cleanup failure'); END`);
  try {
    await expect(dmService.expireDisappearingMessages(ACCOUNT)).rejects.toThrow();
    expect(messageRow(message.id)).toMatchObject({ deleted: 0, content: message.content });
    expect(
      sqlite.prepare('SELECT id FROM message_deletions WHERE rumor LIKE ?').get(`%${message.id}%`),
    ).toBeUndefined();
  } finally {
    sqlite.exec('DROP TRIGGER fail_disappearing_cleanup');
  }
  await dmService.expireDisappearingMessages(ACCOUNT);
  expect(messageRow(message.id)).toMatchObject({ deleted: 1, content: '' });
});

it.each([14, 15, 7])(
  'retains an absolute NIP-40 deadline and drops expired kind %s messages on receipt',
  async (kind) => {
    const now = Math.floor(Date.now() / 1000) * 1000;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const timestamp = now / 1000;
    const message = timedMessage(String(20 + kind));
    const live: Rumor = {
      ...message,
      kind,
      created_at: timestamp - 20,
      tags: [
        ['p', ACCOUNT],
        ['expiration', String(timestamp + 10)],
      ],
    };
    const past = {
      ...live,
      id: String(40 + kind).padStart(64, '0'),
      tags: [
        ['p', ACCOUNT],
        ['expiration', String(timestamp)],
      ],
    };
    try {
      await receiver.storeRumor(live, ACCOUNT, undefined, undefined, { intake: 'live' });
      expect(messageRow(live.id)).toMatchObject({ expires_at: now + 10_000 });
      await expect(
        receiver.storeRumor(past, ACCOUNT, undefined, undefined, { intake: 'live' }),
      ).resolves.toBe(false);
      expect(messageRow(past.id)).toBeUndefined();
      expect(hasEvent(past)).toBe(false);

      clock.mockReturnValue(now + 10_001);
      await dmService.expireDisappearingMessages(ACCOUNT);
      expect(messageRow(live.id)).toMatchObject({
        deleted: 1,
        content: '',
        expires_at: now + 10_000,
      });
      expect(
        mockDatabase!.sqlite
          .prepare('SELECT id FROM message_deletions WHERE rumor LIKE ?')
          .get(`%${live.id}%`),
      ).toBeUndefined();
      expect(
        await receiver.storeRumor(past, ACCOUNT, undefined, undefined, { intake: 'history' }),
      ).toBe(false);
    } finally {
      clock.mockRestore();
    }
  },
);

it('honors direct message expiration when a group tag cannot establish a group', async () => {
  const now = Math.floor(Date.now() / 1000);
  const peer = '38'.repeat(32);
  const make = (deadline: number) =>
    buildRumor(
      {
        kind: 14,
        content: 'Direct message with an empty group tag',
        created_at: now - 10,
        tags: [
          ['p', ACCOUNT],
          ['h', ''],
          ['expiration', String(deadline)],
        ],
      },
      peer,
    );
  const expired = make(now - 1);
  const live = make(now + 300);
  await expect(dmService.importRumors(ACCOUNT, [expired, live])).resolves.toMatchObject({
    inserted: 1,
  });
  expect(messageRow(expired.id)).toBeUndefined();
  expect(messageRow(live.id)).toMatchObject({ expires_at: (now + 300) * 1000, deleted: 0 });
});

it('keeps targets hidden when their history deletions are processed first', async () => {
  const historyPeer = 'cd'.repeat(32);
  const history = new DmService() as unknown as {
    accountPubkey: string;
    encryptionKeypair: object;
    persistHistoryPage(page: Event[], epoch: number): Promise<void>;
  };
  history.accountPubkey = ACCOUNT;
  history.encryptionKeypair = {};
  const message = (id: string): Rumor => ({
    id: id.repeat(32),
    kind: 14,
    pubkey: ACCOUNT,
    created_at: 100,
    content: 'Original',
    tags: [['p', historyPeer]],
  });
  const deletion = (id: string, target: string): Rumor => ({
    id: id.repeat(32),
    kind: 5,
    pubkey: ACCOUNT,
    created_at: 101,
    content: '',
    tags: [
      ['p', ACCOUNT],
      ['e', target],
      ['k', '14'],
    ],
  });
  const first = message('c1');
  const later = message('c2');
  const visible = message('c3');
  const reaction: Rumor = {
    id: 'c4'.repeat(32),
    kind: 7,
    pubkey: historyPeer,
    created_at: 102,
    content: '👍',
    tags: [
      ['p', ACCOUNT],
      ['e', visible.id],
    ],
  };
  const rumors = [
    first,
    later,
    visible,
    reaction,
    deletion('c5', first.id),
    deletion('c6', later.id),
  ];
  const lookup = new Map(rumors.map((rumor) => [`history-${rumor.id}`, rumor]));
  let releaseDecode!: () => void;
  const blockedDecode = new Promise<void>((resolve) => {
    releaseDecode = resolve;
  });
  let startDecode!: () => void;
  const decodeStarted = new Promise<void>((resolve) => {
    startDecode = resolve;
  });
  const unwrap = jest.mocked(unwrapGiftWrapForAccount).mockImplementation(async (wrap) => {
    if (wrap.id === 'unverified-tail') {
      startDecode();
      await blockedDecode;
      return { status: 'unsupported', reason: 'missing-encryption-key-tag' };
    }
    return {
      status: 'decrypted',
      value: {
        giftWrap: wrap,
        seal: wrap,
        rumor: lookup.get(wrap.id)!,
        senderEncryptionPubkey: historyPeer,
      },
    };
  });
  const page = (...items: Rumor[]): Event[] =>
    items.map((rumor, index) => ({
      id: `history-${rumor.id}`,
      kind: 1059,
      pubkey: historyPeer,
      created_at: 200 - index,
      content: '',
      sig: '',
      tags: [['p', ACCOUNT]],
    }));
  const sqlite = mockDatabase!.sqlite;
  // Detect a transient visible insert, even if a later write eventually hides it.
  sqlite.exec(`
    CREATE TEMP TRIGGER require_history_target_hidden BEFORE INSERT ON messages
    WHEN new.id IN ('${first.id}', '${later.id}') AND new.deleted = 0
      AND NOT EXISTS (SELECT 1 FROM messages WHERE account_pubkey = new.account_pubkey AND id = new.id)
    BEGIN SELECT raise(ABORT, 'history target became visible'); END
  `);
  const firstPage = page(rumors[4], rumors[5], reaction, visible);
  const relayA = history.persistHistoryPage(
    [...firstPage, { ...firstPage[0], id: 'unverified-tail' }],
    0,
  );
  try {
    await decodeStarted;
    // Relay B finishes its page while Relay A is still verifying its tail.
    await history.persistHistoryPage(page(first), 0);
    expect(messageRow(first.id)?.deleted).toBe(1);
    releaseDecode();
    await relayA;
    expect(messageRow(later.id)).toBeUndefined();
    expect(
      sqlite
        .prepare('SELECT reply_to_id FROM messages WHERE account_pubkey = ? AND id = ?')
        .get(ACCOUNT, reaction.id),
    ).toEqual({ reply_to_id: visible.id });
    expect(hasEvent(reaction)).toBe(false);
    expect(
      sqlite
        .prepare(
          `
      SELECT last_message_id, reaction_preview_pending FROM conversations
      WHERE account_pubkey = ? AND conversation_key = ?
    `,
        )
        .get(ACCOUNT, historyPeer),
    ).toEqual({
      last_message_id: visible.id,
      reaction_preview_pending: 0,
    });
    await history.persistHistoryPage(page(later), 0);
    expect(messageRow(later.id)?.deleted).toBe(1);
  } finally {
    releaseDecode();
    await relayA.catch(() => {});
    sqlite.exec('DROP TRIGGER require_history_target_hidden');
    unwrap.mockReset();
  }
});

it('rechecks cancellation when a queued Relay deletion or message receives the writer lock', async () => {
  const history = new DmService() as unknown as {
    applyMessageDeletion(
      account: string,
      rumor: Rumor,
      keepPending: boolean,
      isCurrent: () => boolean,
    ): Promise<boolean | null>;
    storeRumor(
      rumor: Rumor,
      account: string,
      sourceRelays: undefined,
      profile: undefined,
      options: { intake: 'history'; isCurrent: () => boolean },
    ): Promise<boolean>;
  };
  const target: Rumor = {
    id: 'd7'.repeat(32),
    kind: 14,
    pubkey: ACCOUNT,
    created_at: 1,
    tags: [['p', PEER]],
    content: 'Stale history',
  };
  const deletion: Rumor = {
    id: 'd8'.repeat(32),
    kind: 5,
    pubkey: ACCOUNT,
    created_at: 2,
    tags: [
      ['p', ACCOUNT],
      ['e', target.id],
      ['k', '14'],
    ],
    content: '',
  };
  let current = true;
  const isCurrent = () => current;
  const deleted = history.applyMessageDeletion(ACCOUNT, deletion, true, isCurrent);
  const stored = history.storeRumor(target, ACCOUNT, undefined, undefined, {
    intake: 'history',
    isCurrent,
  });
  current = false;
  await expect(deleted).resolves.toBeNull();
  await expect(stored).resolves.toBe(false);
  expect(messageRow(target.id)).toBeUndefined();
  expect(
    mockDatabase!.sqlite
      .prepare('SELECT id FROM message_deletions WHERE account_pubkey = ? AND id = ?')
      .get(ACCOUNT, deletion.id),
  ).toBeUndefined();
});

const REACTION_PEER = '2'.repeat(64);
const REACTION_TARGET = 'f1'.repeat(32);

function directReaction(id: string, at: number, overrides: Partial<Rumor> = {}): Rumor {
  return {
    id: id.repeat(32),
    pubkey: REACTION_PEER,
    kind: 7,
    created_at: at,
    content: '👍',
    tags: [
      ['p', ACCOUNT],
      ['e', REACTION_TARGET],
      ['ms', '123'],
    ],
    ...overrides,
  };
}

function readReactionPreview(account = ACCOUNT) {
  return mockDatabase!.sqlite
    .prepare(
      `
    SELECT reaction_preview_event_id, reaction_preview_order_at, reaction_preview_pending
    FROM conversations WHERE account_pubkey = ? AND conversation_key = ?
  `,
    )
    .get(account, REACTION_PEER);
}

function receiveReaction(rumor: Rumor, intake: Intake = 'live') {
  return receiver.storeRumor(rumor, ACCOUNT, undefined, undefined, { intake });
}

describe('direct reaction previews', () => {
  beforeEach(async () => {
    const sqlite = mockDatabase!.sqlite;
    sqlite
      .prepare('DELETE FROM notification_events WHERE account_pubkey = ? AND conversation_key = ?')
      .run(ACCOUNT, REACTION_PEER);
    sqlite
      .prepare('DELETE FROM messages WHERE account_pubkey = ? AND conversation_key = ?')
      .run(ACCOUNT, REACTION_PEER);
    sqlite
      .prepare('DELETE FROM conversations WHERE account_pubkey = ? AND conversation_key = ?')
      .run(ACCOUNT, REACTION_PEER);
    await receiveReaction(
      {
        id: REACTION_TARGET,
        pubkey: ACCOUNT,
        kind: 14,
        created_at: 400,
        content: 'Private target text',
        tags: [['p', REACTION_PEER]],
      },
      'local',
    );
  });

  const readState = () =>
    mockDatabase!.sqlite
      .prepare(
        `SELECT unread_count, last_read_at, last_read_order_at, last_read_message_id,
                last_message_id, updated_order_at, reaction_preview_pending, deleted, has_replied
         FROM conversations WHERE account_pubkey = ? AND conversation_key = ?`,
      )
      .get(ACCOUNT, REACTION_PEER);

  it('advances the read cursor on a local reaction and again on retraction', async () => {
    await dmService.markConversationAsUnread(ACCOUNT, REACTION_PEER);
    const { rumorId } = await dmService.sendReaction({
      accountPubkey: ACCOUNT,
      recipientPubkeys: [REACTION_PEER],
      targetMessageId: REACTION_TARGET,
      emoji: '👍',
    });
    expect(readState()).toMatchObject({
      unread_count: 0,
      last_read_message_id: rumorId,
      last_message_id: REACTION_TARGET,
      updated_order_at: 400000,
      reaction_preview_pending: 0,
    });
    await dmService.captureUnreadAndMarkRead(ACCOUNT, REACTION_PEER);
    expect(readState()?.last_read_message_id).toBe(rumorId);
    await dmService.markConversationAsUnread(ACCOUNT, REACTION_PEER);
    await dmService.retractReaction(ACCOUNT, REACTION_PEER, rumorId);
    const deletion = mockDatabase!.sqlite
      .prepare(
        'SELECT id, order_at FROM message_deletions WHERE account_pubkey = ? AND rumor LIKE ?',
      )
      .get(ACCOUNT, '%' + rumorId + '%');
    await dmService.captureUnreadAndMarkRead(ACCOUNT, REACTION_PEER);
    expect(readState()).toMatchObject({
      last_read_message_id: deletion?.id,
      last_read_order_at: deletion?.order_at,
      unread_count: 0,
      last_message_id: REACTION_TARGET,
    });
  });

  it('reads through our synced deletion but leaves newer messages unread', async () => {
    const incoming = (id: string, at: number) =>
      directReaction(id, at, { kind: 14, content: 'text', tags: [['p', ACCOUNT]] });
    const target = incoming('d1', 460);
    const later = incoming('d3', 510);
    for (const message of [target, incoming('d2', 480), later]) await receiveReaction(message);
    const remove = (id: string, author: string, at: number): Rumor => ({
      id: id.repeat(32),
      kind: 5,
      pubkey: author,
      created_at: at,
      content: '',
      tags: [
        ['p', ACCOUNT],
        ['e', target.id],
        ['k', '14'],
        ['ms', '123'],
      ],
    });
    await dmService.importRumors(ACCOUNT, [remove('d4', REACTION_PEER, 490)]);
    expect(readState()).toMatchObject({ unread_count: 2, last_read_message_id: REACTION_TARGET });
    const mine = remove('d5', ACCOUNT, 500);
    await dmService.importRumors(ACCOUNT, [mine]);
    await dmService.importRumors(ACCOUNT, [remove('d6', ACCOUNT, 470)]);
    expect(readState()).toMatchObject({
      unread_count: 1,
      last_read_message_id: mine.id,
      last_read_order_at: 500123,
      last_message_id: later.id,
    });
    expect(await dmService.captureUnreadAndMarkRead(ACCOUNT, REACTION_PEER)).toMatchObject({
      firstUnreadMessageId: later.id,
    });
  });

  it('marks other earlier messages read when deleting one incoming message locally', async () => {
    for (const id of ['a7', 'a8'])
      await receiveReaction(directReaction(id, 460, { kind: 14, content: 'text' }));
    await dmService.deleteMessage(ACCOUNT, 'a8'.repeat(32), false);
    expect(readState()).toMatchObject({ unread_count: 0, last_message_id: 'a7'.repeat(32) });
  });

  it.each([true, false])(
    'remembers a retraction before the first chat message (deletion first: %s)',
    async (first) => {
      const peer = (first ? '87' : '88').repeat(32);
      const source = directReaction(first ? '8a' : '8b', 451, {
        kind: 14,
        pubkey: peer,
        tags: [['p', ACCOUNT]],
      });
      const reaction = directReaction(first ? '8c' : '8d', 460, {
        pubkey: ACCOUNT,
        tags: [
          ['p', peer],
          ['e', source.id],
        ],
      });
      const deletion: Rumor = {
        id: (first ? '8e' : '8f').repeat(32),
        kind: 5,
        pubkey: ACCOUNT,
        created_at: 490,
        tags: [
          ['p', peer],
          ['e', reaction.id],
          ['k', '7'],
        ],
        content: '',
      };
      const incoming = dmService as unknown as {
        applyMessageDeletion(account: string, rumor: Rumor, pending: boolean): Promise<unknown>;
      };
      if (first) await incoming.applyMessageDeletion(ACCOUNT, deletion, true);
      await receiveReaction(reaction, 'history');
      if (!first) await incoming.applyMessageDeletion(ACCOUNT, deletion, true);
      await receiveReaction(source, 'history');
      expect(
        mockDatabase!.sqlite
          .prepare(
            'SELECT unread_count, last_read_message_id, last_message_id FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
          )
          .get(ACCOUNT, peer),
      ).toEqual({ unread_count: 0, last_read_message_id: deletion.id, last_message_id: source.id });
      expect(messageRow(reaction.id)?.deleted).toBe(1);
    },
  );

  it('reads through a synced reaction only, even with late messages and older reactions', async () => {
    const mine = (id: string, at: number) =>
      directReaction(id, at, {
        pubkey: ACCOUNT,
        tags: [
          ['p', REACTION_PEER],
          ['e', REACTION_TARGET],
          ['ms', '123'],
        ],
      });
    const incoming = (id: string, at: number) =>
      directReaction(id, at, { kind: 14, content: 'text' });
    await receiveReaction(incoming('b1', 450));
    const later = incoming('b2', 501);
    await receiveReaction(later);
    const reaction = mine('f4', 500);
    await receiveReaction(reaction, 'recovery');
    await receiveReaction(mine('f5', 420), 'history');
    await receiveReaction(incoming('b3', 499), 'history');
    expect(hasEvent(reaction)).toBe(false);
    expect(readState()).toMatchObject({
      unread_count: 1,
      last_read_at: 500,
      last_read_order_at: 500123,
      last_read_message_id: reaction.id,
      last_message_id: later.id,
      updated_order_at: 501123,
    });
    expect(await dmService.captureUnreadAndMarkRead(ACCOUNT, REACTION_PEER)).toMatchObject({
      unreadCount: 1,
      firstUnreadMessageId: later.id,
    });
  });

  it.each(['during', 'after'])(
    'keeps a synced reaction received %s deletion without reopening the chat',
    async (timing) => {
      const remove = () =>
        dmService.deleteConversation(ACCOUNT, REACTION_PEER, {
          orderAt: 450000,
          futureMessages: [],
        });
      const incoming = (id: string, at: number) =>
        directReaction(id, at, { kind: 14, content: 'text', tags: [['p', ACCOUNT]] });
      const original = incoming('a1', 499);
      const later = incoming('a2', 501);
      const mine = directReaction('a3', 500, {
        pubkey: ACCOUNT,
        tags: [
          ['p', REACTION_PEER],
          ['e', original.id],
          ['ms', '123'],
        ],
      });
      if (timing === 'after') await remove();
      await receiveReaction(mine, 'recovery');
      if (timing === 'during') await remove();
      expect(readState()).toMatchObject({
        deleted: 1,
        has_replied: 0,
        last_message_id: null,
        unread_count: 0,
      });
      await receiveReaction(original, 'history');
      await receiveReaction(later);
      expect(readState()).toMatchObject({
        unread_count: 1,
        last_read_order_at: 500123,
        last_read_message_id: mine.id,
      });
      expect(await dmService.captureUnreadAndMarkRead(ACCOUNT, REACTION_PEER)).toMatchObject({
        unreadCount: 1,
        firstUnreadMessageId: later.id,
      });
    },
  );

  it('recovers an own reaction received before the first direct message', async () => {
    const peer = '73'.repeat(32);
    const target = '74'.repeat(32);
    const mine = directReaction('75', 502, {
      pubkey: ACCOUNT,
      tags: [
        ['p', peer],
        ['e', target],
      ],
    });
    await receiveReaction(mine, 'history');
    await receiveReaction(
      directReaction('74', 501, { kind: 14, pubkey: peer, tags: [['p', ACCOUNT]] }),
      'history',
    );
    expect(
      mockDatabase!.sqlite
        .prepare(
          'SELECT unread_count, last_read_message_id, last_message_id FROM conversations WHERE account_pubkey = ? AND conversation_key = ?',
        )
        .get(ACCOUNT, peer),
    ).toEqual({ unread_count: 0, last_read_message_id: mine.id, last_message_id: target });
  });

  it('surfaces new forward-caught reactions without alerting or surfacing overlap history', async () => {
    const history = new DmService() as unknown as {
      accountPubkey: string;
      encryptionKeypair: object;
      persistHistoryPage(page: Event[], epoch: number, previewSince?: number): Promise<void>;
    };
    history.accountPubkey = ACCOUNT;
    history.encryptionKeypair = {};
    const old = directReaction('f2', 599);
    const missed = directReaction('f3', 601);
    const lookup = new Map([old, missed].map((rumor) => [`forward-${rumor.id}`, rumor]));
    const unwrap = jest.mocked(unwrapGiftWrapForAccount).mockImplementation(async (wrap) => ({
      status: 'decrypted',
      value: {
        giftWrap: wrap,
        seal: wrap,
        rumor: lookup.get(wrap.id)!,
        senderEncryptionPubkey: REACTION_PEER,
      },
    }));
    const envelope = (rumor: Rumor): Event => ({
      id: `forward-${rumor.id}`,
      kind: 1059,
      pubkey: REACTION_PEER,
      created_at: 500,
      content: '',
      sig: '',
      tags: [['p', ACCOUNT]],
    });
    try {
      await history.persistHistoryPage([envelope(old)], 0, 600);
      expect(readReactionPreview()?.reaction_preview_pending).toBe(0);
      await history.persistHistoryPage([envelope(missed)], 0, 600);
      expect(readReactionPreview()).toMatchObject({
        reaction_preview_event_id: missed.id,
        reaction_preview_pending: 1,
      });
      expect(hasEvent(missed)).toBe(false);
    } finally {
      unwrap.mockReset();
    }
  });

  it('clears only the retracted reaction and the preview that still points to it', async () => {
    const older = directReaction('f2', 598);
    const newer = directReaction('f3', 599, { content: '👎' });
    await receiveReaction(older);
    await receiveReaction(newer);
    const remove = (target: Rumor, pubkey = REACTION_PEER, created_at = 600): Rumor => ({
      id: created_at.toString(16).padStart(64, '0'),
      pubkey,
      kind: 5,
      created_at,
      content: '',
      tags: [
        ['p', ACCOUNT],
        ['e', target.id],
        ['k', '7'],
      ],
    });
    await expect(dmService.importRumors(ACCOUNT, [remove(newer, ACCOUNT)])).resolves.toMatchObject({
      invalid: 1,
    });
    await expect(dmService.importRumors(ACCOUNT, [remove(older)])).resolves.toMatchObject({
      inserted: 1,
    });
    expect(readReactionPreview()).toMatchObject({
      reaction_preview_event_id: newer.id,
      reaction_preview_pending: 1,
    });

    const sqlite = mockDatabase!.sqlite;
    const stored = sqlite.prepare(
      'SELECT deleted FROM messages WHERE account_pubkey = ? AND id = ?',
    );
    expect(stored.get(ACCOUNT, older.id)?.deleted).toBe(1);
    expect(stored.get(ACCOUNT, newer.id)?.deleted).toBe(0);
    expect(hasEvent(newer)).toBe(true);

    await expect(
      dmService.importRumors(ACCOUNT, [remove(newer, REACTION_PEER, 601)]),
    ).resolves.toMatchObject({ inserted: 1 });
    expect(readReactionPreview()).toMatchObject({
      reaction_preview_event_id: newer.id,
      reaction_preview_pending: 0,
    });
    expect(hasEvent(newer)).toBe(false);
    expect(stored.get(ACCOUNT, REACTION_TARGET)?.deleted).toBe(0);
    expect(stored.get(ACCOUNT, newer.id)?.deleted).toBe(1);
  });

  it('stores a reaction retracted before Relay delivery without surfacing it', async () => {
    const reaction = directReaction('f4', 600);
    const request: Rumor = {
      id: 'f5'.repeat(32),
      pubkey: REACTION_PEER,
      kind: 5,
      created_at: 601,
      content: '',
      tags: [
        ['p', ACCOUNT],
        ['e', reaction.id],
        ['k', '7'],
      ],
    };
    const incoming = dmService as unknown as {
      applyMessageDeletion(
        account: string,
        rumor: Rumor,
        keepPending: boolean,
      ): Promise<boolean | null>;
    };
    await incoming.applyMessageDeletion(ACCOUNT, request, true);
    expect(await receiveReaction(reaction)).toBe('hidden');
    expect(readReactionPreview()?.reaction_preview_event_id).toBeNull();
    expect(hasEvent(reaction)).toBe(false);
  });

  it('updates an independent preview cursor for valid reactions to an own message, including recovery', async () => {
    await dmService.markConversationAsUnread(ACCOUNT, REACTION_PEER);
    const ordinaryState = () =>
      mockDatabase!.sqlite
        .prepare(
          `
      SELECT unread_count, last_read_order_at, last_message_id, last_message_at, updated_order_at
      FROM conversations WHERE account_pubkey = ? AND conversation_key = ?
    `,
        )
        .get(ACCOUNT, REACTION_PEER);
    const before = ordinaryState();
    for (const [reaction, intake] of [
      [directReaction('f2', 599), 'history'],
      [directReaction('f3', 598), 'archive'],
      [directReaction('f5', 596, { content: 'arbitrary text 👍' }), 'live'],
      [directReaction('f6', 595, { pubkey: PEER }), 'live'],
    ] as const) {
      await receiveReaction(reaction, intake);
      expect(hasEvent(reaction)).toBe(false);
    }
    expect(readReactionPreview()?.reaction_preview_pending).toBe(0);
    const first = directReaction('ed', 500);
    const sameTime = directReaction('dc', 500, { content: '👎' });
    await receiveReaction(first, 'recovery');
    await receiveReaction(sameTime);
    expect(readReactionPreview()).toEqual({
      reaction_preview_event_id: sameTime.id,
      reaction_preview_order_at: 500123,
      reaction_preview_pending: 1,
    });
    expect(ordinaryState()).toEqual(before);
    const system = await takeNotificationEvents(ACCOUNT, 'system');
    expect(
      system.events.filter((row) => row.event.kind === 'reaction').map((row) => row.message.id),
    ).toEqual([first.id, sameTime.id]);
  });

  it('clears on window activation, keeps the cursor across reopen, and suppresses active receipts', async () => {
    await receiveReaction(directReaction('ea', 500));
    const prior = readReactionPreview();
    const stop = watchReactionPreviewWhileViewing(ACCOUNT, REACTION_PEER);
    try {
      // An unfocused detail is still routed but the user has not seen it.
      expect(readReactionPreview()).toEqual(prior);
      mockUserPresent = true;
      for (const returned of mockReturnListeners) returned();
      // Queue a real write through the same executor to wait for the clear.
      await dmService.markConversationAsUnread(ACCOUNT, REACTION_PEER);
      expect(readReactionPreview()).toEqual({ ...prior, reaction_preview_pending: 0 });
      const active = directReaction('c9', 600);
      await receiveReaction(active);
      expect(hasEvent(active)).toBe(false);
      expect(readReactionPreview()).toEqual({
        reaction_preview_event_id: active.id,
        reaction_preview_order_at: 600123,
        reaction_preview_pending: 0,
      });
    } finally {
      stop();
      mockUserPresent = false;
    }
    const restarted = new DmService() as unknown as typeof receiver;
    expect(
      await restarted.storeRumor(directReaction('ca', 600), ACCOUNT, undefined, undefined, {
        intake: 'recovery',
      }),
    ).toBe(true);
    expect(
      await restarted.storeRumor(directReaction('c9', 600), ACCOUNT, undefined, undefined, {
        intake: 'recovery',
      }),
    ).toBe(false);
    expect(readReactionPreview()?.reaction_preview_pending).toBe(0);
  });

  it('suppresses a preview during concurrent open and removes it if the target is deleted', async () => {
    mockUserPresent = true;
    let stop: (() => void) | undefined;
    try {
      const receive = receiveReaction(directReaction('ab', 701));
      stop = watchReactionPreviewWhileViewing(ACCOUNT, REACTION_PEER);
      await receive;
      expect(readReactionPreview()?.reaction_preview_pending).toBe(0);
      // Simulate a stale presence snapshot in an independent intake runtime.
      mockDatabase!.sqlite
        .prepare(
          `
        UPDATE conversations SET reaction_preview_pending = 1
        WHERE account_pubkey = ? AND conversation_key = ?
      `,
        )
        .run(ACCOUNT, REACTION_PEER);
      for (const change of mockDatabaseListeners)
        change({ external: true, tableName: 'conversations' });
      await dmService.markConversationAsUnread(ACCOUNT, REACTION_PEER);
      expect(readReactionPreview()?.reaction_preview_pending).toBe(0);
      stop();
      stop = undefined;

      const pending = directReaction('ac', 702);
      await receiveReaction(pending);
      expect(readReactionPreview()?.reaction_preview_pending).toBe(1);
      expect(hasEvent(pending)).toBe(true);
      await dmService.deleteMessage(ACCOUNT, REACTION_TARGET, false);
      expect(readReactionPreview()).toEqual({
        reaction_preview_event_id: pending.id,
        reaction_preview_order_at: 702123,
        reaction_preview_pending: 0,
      });
      await receiveReaction(directReaction('ad', 703));
      expect(readReactionPreview()?.reaction_preview_event_id).toBe(pending.id);
      const claimed = await takeNotificationEvents(ACCOUNT, 'foreground');
      expect(claimed.events.map((row) => row.message.id)).not.toContain(pending.id);
    } finally {
      stop?.();
      mockUserPresent = false;
    }
  });

  it('keeps an arrival when the routed chat is closed before a queued clear can run', async () => {
    mockUserPresent = true;
    try {
      const reaction = directReaction('ad', 702);
      const receive = receiveReaction(reaction);
      const stop = watchReactionPreviewWhileViewing(ACCOUNT, REACTION_PEER);
      stop();
      await receive;
      await dmService.markConversationAsUnread(ACCOUNT, REACTION_PEER);
      expect(readReactionPreview()?.reaction_preview_pending).toBe(1);
      expect(hasEvent(reaction)).toBe(true);
    } finally {
      mockUserPresent = false;
    }
  });

  it('does not show or notify on an already expired target', async () => {
    mockDatabase!.sqlite
      .prepare(
        `
      UPDATE messages SET disappear_after_seconds = 30, expires_at = ?
      WHERE account_pubkey = ? AND id = ?
    `,
      )
      .run(Date.now() - 1, ACCOUNT, REACTION_TARGET);
    const expired = directReaction('ae', 500);
    await receiveReaction(expired);
    expect(readReactionPreview()?.reaction_preview_event_id).toBeNull();
    expect(hasEvent(expired)).toBe(false);
  });

  it('keeps the preview for a muted conversation without queuing a notification', async () => {
    mockDatabase!.sqlite
      .prepare(
        'UPDATE conversations SET muted = 1 WHERE account_pubkey = ? AND conversation_key = ?',
      )
      .run(ACCOUNT, REACTION_PEER);
    const muted = directReaction('af', 500);
    await receiveReaction(muted);
    expect(readReactionPreview()?.reaction_preview_event_id).toBe(muted.id);
    expect(hasEvent(muted)).toBe(false);
  });
});

it('stores the outgoing message and skips only its own gift wrap before the relay can echo it', async () => {
  const { relayMessageOutbox } =
    jest.requireActual<typeof import('../relay-message-outbox')>('../relay-message-outbox');
  const accountPubkey = '12'.repeat(32);
  const sqlite = mockDatabase!.sqlite;
  sqlite
    .prepare(
      "INSERT INTO accounts (pubkey, signer_type, added_at, sort_order) VALUES (?, 'nsec', 1, 1)",
    )
    .run(accountPubkey);
  const { rumorId } = await dmService.sendMessage({
    accountPubkey,
    recipientPubkeys: [PEER],
    content: 'before publish',
  });
  expect(
    sqlite
      .prepare('SELECT content FROM messages WHERE account_pubkey = ? AND id = ?')
      .get(accountPubkey, rumorId),
  ).toEqual({ content: 'before publish' });

  const encryptionKeypair = {
    pubkey: 'self-key',
    createdAt: 1,
    key: { account: accountPubkey, role: 'messaging' as const },
  };
  const dmRelays = ['wss://self.example/'];
  const unwrap = jest
    .mocked(unwrapGiftWrapForAccount)
    .mockReset()
    .mockResolvedValue({ status: 'failed' });
  const selfCopies = new Set<string>();
  const peerCopies = new Set<string>();
  const context = {
    accountPubkey,
    encryptionKeypair,
    sourceRelays: dmRelays,
    userPresent: true,
    activeConversation: null,
    isCurrent: () => true,
  };
  jest.mocked(relayPool.publishEvent).mockImplementation(async ({ event, relays, onRelay }) => {
    if (event.tags[0][1] === accountPubkey) {
      selfCopies.add(event.id);
      await dmService.receiveGiftWrap(event, context);
    } else {
      peerCopies.add(event.id);
    }
    for (const relay of relays) onRelay?.(relay, { ok: true });
    return [];
  });
  mockUserPresent = true;
  try {
    relayMessageOutbox.activate({
      accountPubkey,
      encryptionKeypair,
      dmRelays,
      signSeal: jest.fn(),
    });
    await relayMessageOutbox.waitForIdle();
    await relayMessageOutbox.enqueueResend(accountPubkey, rumorId);
    await relayMessageOutbox.waitForIdle();
    expect(selfCopies.size).toBe(2);
    expect(peerCopies.size).toBe(2);
    for (const id of selfCopies) expect(await isGiftWrapProcessed(id, accountPubkey)).toBe(true);
    for (const id of peerCopies) expect(await isGiftWrapProcessed(id)).toBe(false);
    expect(unwrap).not.toHaveBeenCalled();
    const other = { id: 'another-device', kind: 1059, tags: [['p', accountPubkey]] } as Event;
    const rumor = buildRumor(
      { kind: 14, created_at: 100, tags: [['p', PEER]], content: 'sent elsewhere' },
      accountPubkey,
    );
    unwrap.mockResolvedValueOnce({
      status: 'decrypted',
      value: {
        giftWrap: other,
        seal: other,
        rumor,
        senderEncryptionPubkey: encryptionKeypair.pubkey,
      },
    });
    expect(await dmService.receiveGiftWrap(other, context)).toEqual([rumor]);
    expect(unwrap).toHaveBeenCalledTimes(1);
  } finally {
    relayMessageOutbox.deactivate();
    mockUserPresent = false;
    jest.mocked(relayPool.publishEvent).mockReset();
    unwrap.mockReset();
  }
});

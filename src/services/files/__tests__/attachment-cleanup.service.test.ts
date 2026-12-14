import { createHash } from 'node:crypto';

import { buildBlossomUri } from '@/lib/nostr/blossom-uri';
import { platform } from '@/platform';

import {
  proximityFileTransferService,
  type ProximityFileConnection,
} from '@/services/proximity/proximity-file-transfer.service';
import {
  decodeFileRequest,
  encodeFileAccept,
  encodeFileChunk,
  hexToBytes,
  ProximityFileCancelReason,
  ProximityPacketType,
} from '@/services/proximity/proximity-protocol';

import {
  commitMessageAttachment,
  hasAttachmentReferences,
  queueConversationAttachmentCleanup,
  resolveDownloaded,
} from '../attachment-index.service';
import { cleanupQueuedConversationAttachments } from '../attachment-cleanup.service';
import { recordAttachmentMedia } from '../media-index.service';
import { fetchNearbyAttachmentFromBlossom } from '../nearby-file-download.service';

jest.mock('@/db/client', () => {
  const { createNotificationDatabase } = jest.requireActual(
    '@/services/notifications/test-support/database',
  );
  return createNotificationDatabase();
});

const { sqlite, db } = jest.requireMock('@/db/client') as ReturnType<
  typeof import('@/services/notifications/test-support/database').createNotificationDatabase
>;

afterEach(() => jest.restoreAllMocks());

it('keeps shared files and retries only files that failed deletion', async () => {
  const orphan = 'a'.repeat(64);
  const retry = 'b'.repeat(64);
  const shared = 'c'.repeat(64);
  const addFile = sqlite.prepare(
    'INSERT INTO stored_files (ox, mime, downloaded_at) VALUES (?, ?, 1)',
  );
  const queue = sqlite.prepare('INSERT INTO conversation_attachment_cleanup VALUES (?)');
  for (const ox of [orphan, retry, shared]) {
    addFile.run(ox, 'image/png');
    queue.run(ox);
  }
  sqlite.exec(`INSERT INTO messages (account_pubkey, conversation_key, id, sender_pubkey,
    kind, content, created_at, order_at, tags, rumor)
    VALUES ('another-account', 'chat', 'kept', 'peer', 15, '', 1, 1000, '[]', '{}');
    INSERT INTO message_media (account_pubkey, message_id, conversation_key, url, source, media_kind, gallery, created_at, order_at)
    VALUES ('another-account', 'kept', 'chat', 'another-url', 'attachment', 'image', 1, 1, 1000);`);
  sqlite.prepare('INSERT INTO attachment_urls VALUES (?, ?)').run('another-url', shared);

  jest.spyOn(platform.fileSystem, 'documentDirectoryUri').mockResolvedValue('file:///documents/');
  const remove = jest.spyOn(platform.fileSystem, 'delete').mockResolvedValue(undefined);
  remove
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('temporarily unavailable'));
  await cleanupQueuedConversationAttachments();

  expect(sqlite.prepare('SELECT ox FROM stored_files ORDER BY ox').all()).toEqual([
    { ox: retry },
    { ox: shared },
  ]);
  expect(sqlite.prepare('SELECT ox FROM conversation_attachment_cleanup').all()).toEqual([
    { ox: retry },
  ]);
  expect(remove.mock.calls.map(([path]) => path)).toEqual([
    `file:///documents/psstpsst-files/${orphan}.png`,
    `file:///documents/psstpsst-files/${retry}.png`,
  ]);

  await cleanupQueuedConversationAttachments();
  expect(sqlite.prepare('SELECT ox FROM stored_files').all()).toEqual([{ ox: shared }]);
  expect(sqlite.prepare('SELECT ox FROM conversation_attachment_cleanup').all()).toEqual([]);
});

function addAttachmentMessage(
  chat: string,
  id: string,
  url: string,
  ox?: string,
  account = 'me',
): void {
  sqlite
    .prepare(
      `INSERT INTO messages (account_pubkey, conversation_key, id, sender_pubkey,
    kind, content, created_at, order_at, tags, rumor) VALUES (?, ?, ?, 'peer', 15, ?, 1, 1000, '[]', '{}')`,
    )
    .run(account, chat, id, url);
  sqlite
    .prepare(
      `INSERT INTO message_media (account_pubkey, message_id, conversation_key, url, source,
    media_kind, gallery, created_at, order_at) VALUES (?, ?, ?, ?, 'attachment', 'image', 1, 1, 1000)`,
    )
    .run(account, id, chat, url);
  if (ox) sqlite.prepare('INSERT INTO attachment_urls VALUES (?, ?)').run(url, ox);
}

async function deleteAttachmentMessageHistory(chat: string, account = 'me'): Promise<void> {
  await db.transaction(async (tx) => {
    await queueConversationAttachmentCleanup(account, chat, tx);
    sqlite
      .prepare('DELETE FROM messages WHERE account_pubkey = ? AND conversation_key = ?')
      .run(account, chat);
  });
}

it('does not publish a late download after its last message reference was deleted', async () => {
  const ox = 'd'.repeat(64);
  const url = 'https://media.example/deleted';
  addAttachmentMessage('late', 'late-message', url, ox);
  const deletion = deleteAttachmentMessageHistory('late');
  const publish = jest.fn(async () => 'file:///late');
  await expect(
    commitMessageAttachment(url, ox, 'image/png', 100, publish),
  ).resolves.toBeUndefined();
  await deletion;
  expect(publish).not.toHaveBeenCalled();
  expect(sqlite.prepare('SELECT ox FROM stored_files WHERE ox = ?').get(ox)).toBeUndefined();
});

it('allows a late download of a shared hash without restoring the deleted legacy URL', async () => {
  const ox = 'e'.repeat(64);
  const oldUrl = 'https://media.example/legacy';
  addAttachmentMessage('removed', 'removed-message', oldUrl);
  addAttachmentMessage('kept', 'kept-message', 'https://media.example/shared', ox);
  await deleteAttachmentMessageHistory('removed');
  const publish = jest.fn(async () => 'file:///shared');
  await expect(commitMessageAttachment(oldUrl, ox, 'image/png', 100, publish)).resolves.toBe(
    'file:///shared',
  );
  expect(publish).toHaveBeenCalledTimes(1);
  expect(sqlite.prepare('SELECT ox FROM stored_files WHERE ox = ?').get(ox)).toEqual({ ox });
  expect(
    sqlite.prepare('SELECT ox FROM attachment_urls WHERE url = ?').get(oldUrl),
  ).toBeUndefined();
});

it('publishes and finds an attachment whose signed tags used mixed-case hex', async () => {
  const ox = '12ab'.repeat(16);
  const signedOx = '12aB'.repeat(16);
  const url = 'https://media.example/mixed-case';
  const id = 'mixed-case-message';
  addAttachmentMessage('mixed-case', id, url);
  await db.transaction(async (tx) => {
    await recordAttachmentMedia(
      tx,
      {
        id,
        pubkey: 'peer',
        created_at: 1,
        kind: 15,
        content: url,
        tags: [
          ['ox', signedOx],
          ['file-type', 'image/png'],
          ['decryption-key', 'key'],
          ['decryption-nonce', 'nonce'],
        ],
      },
      'me',
      'mixed-case',
    );
  });

  const publish = jest.fn(async () => 'file:///mixed-case');
  await expect(commitMessageAttachment(url, ox, 'image/png', 100, publish)).resolves.toBe(
    'file:///mixed-case',
  );
  await expect(resolveDownloaded({ url, plainSha256Hex: signedOx })).resolves.toEqual({
    ox,
    mime: 'image/png',
  });
  const shared = jest.fn(async () => 'file:///mixed-case');
  await expect(
    commitMessageAttachment('https://media.example/other', ox, 'image/png', 100, shared),
  ).resolves.toBe('file:///mixed-case');
  await deleteAttachmentMessageHistory('mixed-case');
  expect(
    sqlite.prepare('SELECT ox FROM conversation_attachment_cleanup WHERE ox = ?').get(ox),
  ).toEqual({ ox });
});

it('publishes a legacy attachment with an explicitly empty plaintext hash', async () => {
  const ox = '15ab'.repeat(16);
  const url = 'https://media.example/empty-hash';
  const chat = 'empty-hash';
  addAttachmentMessage(chat, chat, url);
  await db.transaction(async (tx) => {
    await recordAttachmentMedia(
      tx,
      {
        id: chat,
        pubkey: 'peer',
        created_at: 1,
        kind: 15,
        content: url,
        tags: [
          ['ox', ''],
          ['decryption-key', 'key'],
          ['decryption-nonce', 'nonce'],
        ],
      },
      'me',
      chat,
    );
  });

  const publish = jest.fn(async () => 'file:///empty-hash');
  await expect(commitMessageAttachment(url, ox, 'image/png', 100, publish)).resolves.toBe(
    'file:///empty-hash',
  );
  await expect(resolveDownloaded({ url })).resolves.toEqual({ ox, mime: 'image/png' });
  await deleteAttachmentMessageHistory(chat);
  expect(
    sqlite.prepare('SELECT ox FROM conversation_attachment_cleanup WHERE ox = ?').get(ox),
  ).toEqual({ ox });
});

it('keeps separate signed attachments that share the same remote URL', async () => {
  const url = 'https://media.example/reused';
  const firstHash = '13ab'.repeat(16);
  const secondHash = '14ef'.repeat(16);
  for (const [chat, ox] of [
    ['url-first', firstHash],
    ['url-second', secondHash],
  ]) {
    addAttachmentMessage(chat, chat, url);
    await db.transaction(async (tx) => {
      await recordAttachmentMedia(
        tx,
        {
          id: chat,
          pubkey: 'peer',
          created_at: 1,
          kind: 15,
          content: url,
          tags: [
            ['ox', ox],
            ['decryption-key', 'key'],
            ['decryption-nonce', 'nonce'],
          ],
        },
        'me',
        chat,
      );
    });
  }
  // Older versions kept just the most recent hash for this URL.
  sqlite.prepare('INSERT INTO attachment_urls VALUES (?, ?)').run(url, secondHash);
  for (const ox of [firstHash, secondHash]) {
    await expect(commitMessageAttachment(url, ox, 'image/png', 100, async () => ox)).resolves.toBe(
      ox,
    );
  }
  await deleteAttachmentMessageHistory('url-first');
  expect(
    sqlite
      .prepare('SELECT ox FROM conversation_attachment_cleanup WHERE ox IN (?, ?)')
      .all(firstHash, secondHash),
  ).toEqual([{ ox: firstHash }]);
  await expect(hasAttachmentReferences(firstHash)).resolves.toBe(false);
  await expect(hasAttachmentReferences(secondHash)).resolves.toBe(true);
  const publish = jest.fn(async () => firstHash);
  await expect(
    commitMessageAttachment(url, firstHash, 'image/png', 100, publish),
  ).resolves.toBeUndefined();
  expect(publish).not.toHaveBeenCalled();
});

it('queues a download when deletion starts while the file is being published', async () => {
  const ox = 'f'.repeat(64);
  const url = 'https://media.example/active';
  addAttachmentMessage('active', 'active-message', url);
  let begin!: () => void;
  const started = new Promise<void>((resolve) => {
    begin = resolve;
  });
  let finish!: () => void;
  const unpublished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const publication = commitMessageAttachment(url, ox, 'image/png', 100, async () => {
    begin();
    await unpublished;
    return 'file:///active';
  });
  await started;
  const deletion = deleteAttachmentMessageHistory('active');
  finish();
  await expect(publication).resolves.toBe('file:///active');
  await deletion;
  expect(
    sqlite.prepare('SELECT ox FROM conversation_attachment_cleanup WHERE ox = ?').get(ox),
  ).toEqual({ ox });
});

function nearbyFixture(marker: number) {
  const files = new Map<string, Uint8Array>();
  const plain = Uint8Array.of(marker, 3, 4);
  const cipher = Uint8Array.of(marker, ...new Uint8Array(18));
  const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
  const accountPubkey = '10'.repeat(32);
  const rumorId = marker.toString(16).padStart(2, '0').repeat(32);
  const cipherSha256Hex = hash(cipher);
  const offer = {
    url: buildBlossomUri(cipherSha256Hex, ['https://media.example']),
    cipherSha256Hex,
    plainSha256Hex: hash(plain),
    mime: 'image/png',
    size: cipher.length,
    plainSize: plain.length,
    decryptionKeyHex: '11'.repeat(32),
    decryptionNonceHex: '12'.repeat(12),
  };
  const chat = 'nearby-' + marker;
  addAttachmentMessage(chat, rumorId, offer.url, offer.plainSha256Hex, accountPubkey);
  const fs = platform.fileSystem;
  jest.spyOn(fs, 'documentDirectoryUri').mockResolvedValue('file:///documents/');
  jest.spyOn(fs, 'availableDiskSpace').mockResolvedValue(10_000_000);
  jest.spyOn(fs, 'makeDirectory').mockResolvedValue(undefined);
  jest.spyOn(fs, 'stat').mockImplementation(async (path) => ({
    exists: files.has(path),
    size: files.get(path)?.length ?? null,
    isDirectory: false,
    creationTime: null,
    modificationTime: null,
  }));
  jest.spyOn(fs, 'delete').mockImplementation(async (path) => {
    files.delete(path);
  });
  jest.spyOn(fs, 'openWriteHandle').mockImplementation(async (path) => ({
    writeBytes: async (bytes) => {
      files.set(path, bytes);
    },
    close: async () => {},
  }));
  jest.spyOn(fs, 'readBytes').mockImplementation(async (path) => files.get(path)!);
  jest.spyOn(fs, 'writeBytes').mockImplementation(async (path, bytes) => {
    files.set(path, bytes);
  });
  const move = jest.spyOn(fs, 'move').mockImplementation(async (source, destination) => {
    files.set(destination, files.get(source)!);
    files.delete(source);
  });
  jest.spyOn(platform.deviceCrypto, 'sha256Hex').mockImplementation(async (bytes) => hash(bytes));
  return {
    accountPubkey,
    rumorId,
    offer,
    plain,
    cipher,
    files,
    move,
    deleteHistory: () => deleteAttachmentMessageHistory(chat, accountPubkey),
  };
}

it('discards a Nearby network transfer that completes after deletion', async () => {
  const fixture = nearbyFixture(1);
  jest.spyOn(platform.fileSystem, 'requestRemoteFile').mockImplementationOnce(async () => {
    await fixture.deleteHistory();
    return { status: 200, headers: {}, body: fixture.cipher };
  });
  jest.spyOn(platform.deviceCrypto, 'aesGcmDecrypt').mockResolvedValue(fixture.plain);

  await expect(
    fetchNearbyAttachmentFromBlossom({
      accountPubkey: fixture.accountPubkey,
      peerPubkey: 'peer',
      rumorId: fixture.rumorId,
      offer: fixture.offer,
    }),
  ).rejects.toMatchObject({ name: 'AbortError' });

  expect(fixture.files.size).toBe(0);
  expect(fixture.move).not.toHaveBeenCalled();
  expect(
    sqlite
      .prepare('SELECT rumor_id FROM proximity_file_partials WHERE rumor_id = ?')
      .get(fixture.rumorId),
  ).toBeUndefined();
  expect(
    sqlite.prepare('SELECT ox FROM stored_files WHERE ox = ?').get(fixture.offer.plainSha256Hex),
  ).toBeUndefined();
});

it('discards a Nearby Bluetooth transfer that completes after deletion', async () => {
  const fixture = nearbyFixture(2);
  jest
    .spyOn(platform.deviceCrypto, 'randomUUID')
    .mockResolvedValue('00000000-0000-4000-8000-000000000000');
  let reportRequest!: (id: Uint8Array) => void;
  const request = new Promise<Uint8Array>((resolve) => {
    reportRequest = resolve;
  });
  const send = jest.fn(async (type: ProximityPacketType, payload: Uint8Array) => {
    if (type === ProximityPacketType.FileRequest)
      reportRequest(decodeFileRequest(payload).transferId);
  });
  const connection: ProximityFileConnection = {
    id: 'nearby',
    accountPubkey: fixture.accountPubkey,
    localPubkey: fixture.accountPubkey,
    peerPubkey: 'peer',
    send,
  };
  const download = proximityFileTransferService.fetchDirect({
    connection,
    rumorId: fixture.rumorId,
    offer: fixture.offer,
  });
  const cancelled = expect(download).rejects.toMatchObject({
    reason: ProximityFileCancelReason.UserCancelled,
  });
  const transferId = await request;
  await proximityFileTransferService.handleRecord(
    connection,
    ProximityPacketType.FileAccept,
    encodeFileAccept({
      transferId,
      ox: hexToBytes(fixture.offer.plainSha256Hex),
      plainSize: fixture.plain.length,
      acceptedOffset: 0,
      chunkSize: 16 * 1024,
      windowChunks: 1,
    }),
  );
  await fixture.deleteHistory();
  await proximityFileTransferService.handleRecord(
    connection,
    ProximityPacketType.FileChunk,
    encodeFileChunk({
      transferId,
      offset: 0,
      data: fixture.plain,
    }),
  );
  await cancelled;

  expect(fixture.files.size).toBe(0);
  expect(fixture.move).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalledWith(ProximityPacketType.FileComplete, expect.anything());
  expect(
    sqlite
      .prepare('SELECT rumor_id FROM proximity_file_partials WHERE rumor_id = ?')
      .get(fixture.rumorId),
  ).toBeUndefined();
  expect(
    sqlite.prepare('SELECT ox FROM stored_files WHERE ox = ?').get(fixture.offer.plainSha256Hex),
  ).toBeUndefined();
});

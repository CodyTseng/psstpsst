import { readFileSync } from 'node:fs';
import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  matchFilters,
  type Event,
} from 'nostr-tools';

import { observedPeerKeyService } from '../../dm/observed-peer-key.service';
import { encryptionKeyWatcher } from '../../dm/encryption-key-watcher';
import { loadSenderMediaServers, loadAccountMediaServers } from '../../files/media-server.service';
import { COMMAND_KIND } from '@/lib/nostr/commands';
import { DISCOVERY_RELAYS } from '@/lib/nostr/relay-url';
import { applicationTestDatabase } from '@/services/explore/testing/database';
import {
  getKnownDmRelays,
  loadAccountDmRelays,
  loadLocalWriteRelays,
} from '../../relay/relay-list.service';
import { relayPool } from '../../relay/relay-pool';
import { resolvePeerOutbox } from '../../relay/relay-router';
import {
  getReplaceableEvent,
  invalidateReplaceableEvents,
  storeReplaceableEvent,
} from '../../relay/replaceable-events.service';
import { refreshProfileMetadata } from '../profile-metadata.service';
import { fetchProfiles, getProfile } from '../profile.service';

let mockFixture: ReturnType<typeof applicationTestDatabase>;
jest.mock('@/db/client', () => ({
  get db() {
    return mockFixture.db;
  },
}));
jest.mock('../../relay/relay-pool', () => ({ relayPool: { query: jest.fn() } }));
jest.mock('../../notifications/push-registration.service', () => ({
  pushRegistrationService: { reconcile: jest.fn() },
}));

const query = jest.mocked(relayPool.query);
let events: Event[];
let source: string;
let key: Uint8Array;
let author: string;

const publishedKeys = [getPublicKey(generateSecretKey()), getPublicKey(generateSecretKey())];
const sealKey = getPublicKey(generateSecretKey());

function snapshot(version: number) {
  const sign = (kind: number, tags: string[][], content = '') =>
    finalizeEvent({ kind, tags, content, created_at: version }, key);
  return [
    sign(10002, [
      ['r', `wss://read${version}.example/`, 'read'],
      ['r', `wss://write${version}.example/`, 'write'],
    ]),
    sign(0, [], JSON.stringify({ name: `Name ${version}` })),
    sign(10050, [['relay', `wss://dm${version}.example/`]]),
    sign(COMMAND_KIND, [
      ['d', 'help'],
      ['s', 'kind:14'],
    ]),
    sign(10044, [['n', publishedKeys[version - 1]]]),
    sign(10063, [['server', `https://media${version}.example/`]]),
  ];
}

beforeEach(() => {
  mockFixture = applicationTestDatabase();
  mockFixture.sqlite
    .exec(`CREATE TABLE profiles(pubkey TEXT PRIMARY KEY, name TEXT, display_name TEXT,
    picture TEXT, nip05 TEXT, lud06 TEXT, lud16 TEXT, about TEXT, raw_event TEXT, fetched_at INTEGER)`);
  mockFixture.sqlite.exec(
    `CREATE TABLE encryption_key_announcements(pubkey TEXT PRIMARY KEY, encryption_pubkey TEXT, event_id TEXT, event_created_at INTEGER, raw_event TEXT, fetched_at INTEGER)`,
  );
  for (const migration of [
    '0052_observed-peer-encryption-keys',
    '0053_peer-key-announcement-checked-at',
    '0007_media_server_lists',
  ]) {
    mockFixture.sqlite.exec(
      readFileSync(`${process.cwd()}/src/db/migrations/${migration}.sql`, 'utf8'),
    );
  }
  key = generateSecretKey();
  events = snapshot(1);
  author = events[0].pubkey;
  source = 'wss://write1.example/';
  query.mockReset().mockImplementation(async ({ filter, filters, relays }) => {
    const requested = filters ?? [filter];
    return events.filter(
      (event) =>
        matchFilters(requested, event) && (event.kind === 10002 || relays.includes(source)),
    );
  });
});

afterEach(() => {
  encryptionKeyWatcher.destroy();
  observedPeerKeyService.invalidateCache();
  invalidateReplaceableEvents();
  mockFixture.sqlite.close();
});

const command = () => getReplaceableEvent({ pubkey: author, kind: COMMAND_KIND, dTag: 'help' });

it('refreshes warm caches via the new write relays and shares overlapping visits', async () => {
  await refreshProfileMetadata(author);
  expect((await getProfile(author))?.name).toBe('Name 1');
  expect((await observedPeerKeyService.resolve(author))?.encryptionPubkey).toBe(publishedKeys[0]);
  expect(await loadSenderMediaServers(author)).toEqual(['https://media1.example/']);
  expect(await getKnownDmRelays(author)).toEqual(['wss://dm1.example/']);
  expect((await command())?.id).toBe(events[3].id);

  query.mockClear();
  events = snapshot(2);
  source = 'wss://write2.example/';
  await Promise.all([refreshProfileMetadata(author), refreshProfileMetadata(author)]);
  expect(await resolvePeerOutbox(author)).toMatchObject({
    read: ['wss://read2.example/'],
    write: ['wss://write2.example/'],
  });
  expect((await getProfile(author))?.name).toBe('Name 2');
  expect(await getKnownDmRelays(author)).toEqual(['wss://dm2.example/']);
  expect((await command())?.id).toBe(events[3].id);
  expect(query.mock.calls.filter(([q]) => q.filter?.kinds?.includes(10002))).toHaveLength(
    DISCOVERY_RELAYS.length,
  );
  expect(await loadSenderMediaServers(author)).toEqual(['https://media2.example/']);
  expect((await observedPeerKeyService.resolve(author))?.encryptionPubkey).toBe(publishedKeys[1]);
  const lookups = query.mock.calls.map(([q]) => q).filter((q) => q.relays.includes(source));
  expect(lookups).toHaveLength(4);
  expect(lookups.filter((q) => q.filter?.kinds?.includes(10044))).toMatchObject([
    { relays: expect.arrayContaining([source, 'wss://dm2.example/']) },
  ]);
  query.mockClear();
  await fetchProfiles([author]);
  expect(query).not.toHaveBeenCalled();
});

it('uses known routes after discovery failure and isolates failed DM queries', async () => {
  await refreshProfileMetadata(author);
  events = snapshot(2);
  query.mockImplementation(async ({ filter, filters, relays }) => {
    if (filter || !relays.includes(source)) throw new Error('offline');
    return events.filter((event) => matchFilters(filters, event));
  });
  await refreshProfileMetadata(author);
  expect((await getProfile(author))?.name).toBe('Name 2');
  expect((await command())?.id).toBe(events[3].id);
  expect(await getKnownDmRelays(author)).toEqual(['wss://dm1.example/']);
  expect(await resolvePeerOutbox(author)).toMatchObject({ write: ['wss://write1.example/'] });
});

it('does not regress cold in-memory caches on older relay results', async () => {
  const newer = snapshot(2);
  await storeReplaceableEvent(newer[0]);
  await storeReplaceableEvent(newer[2]);
  source = 'wss://write2.example/';
  await refreshProfileMetadata(author);
  expect(await resolvePeerOutbox(author)).toMatchObject({ write: ['wss://write2.example/'] });
  expect(await getKnownDmRelays(author)).toEqual(['wss://dm2.example/']);
});

it('replaces a cached DM list with an explicitly cleared signed list', async () => {
  await refreshProfileMetadata(author);
  events[2] = finalizeEvent({ kind: 10050, tags: [], content: '', created_at: 2 }, key);
  await refreshProfileMetadata(author);
  expect(await getKnownDmRelays(author)).toEqual([]);
});

function ownProfile() {
  for (const migration of [
    '0045_configuration-outbox',
    '0086_routing-settings-edits',
    '0087_relay-publish-retries',
    '0089_routing-settings-edit-time',
  ]) {
    mockFixture.sqlite.exec(
      readFileSync(`${process.cwd()}/src/db/migrations/${migration}.sql`, 'utf8'),
    );
  }
  mockFixture.sqlite.prepare('INSERT INTO accounts(pubkey) VALUES (?)').run(author);
  mockFixture.sqlite.exec(`CREATE TABLE relay_lists(account_pubkey TEXT, relay_url TEXT,
    read INTEGER, write INTEGER, updated_at INTEGER, PRIMARY KEY(account_pubkey,relay_url))`);
  return {
    isCurrent: jest.fn(() => true),
    onRoutingChanged: jest.fn(),
    onKeyAnnouncement: jest.fn(),
  };
}

it('updates the active inbox from the new write relay and skips unchanged echoes', async () => {
  const own = ownProfile();
  await refreshProfileMetadata(author, own);
  expect(await loadAccountDmRelays(author)).toEqual(['wss://dm1.example/']);
  own.onRoutingChanged.mockClear();
  events = snapshot(2);
  source = 'wss://write2.example/';
  await refreshProfileMetadata(author, own);
  expect(await loadLocalWriteRelays(author)).toEqual([source]);
  expect(await loadAccountDmRelays(author)).toEqual(['wss://dm2.example/']);
  await refreshProfileMetadata(author, own);
  expect(own.onRoutingChanged).toHaveBeenCalledTimes(1);
});

it('rebuilds when only the effective write list changes', async () => {
  const own = ownProfile();
  await refreshProfileMetadata(author, own);
  own.onRoutingChanged.mockClear();
  events[0] = snapshot(2)[0];
  source = 'wss://write2.example/';
  await refreshProfileMetadata(author, own);
  expect(own.onRoutingChanged).toHaveBeenCalledTimes(1);
});

it('respects pending local edits and an account switch before inbox commit', async () => {
  const own = ownProfile();
  const pending = mockFixture.sqlite.prepare(`INSERT INTO routing_settings_edits
    (account_pubkey,kind,urls,revision,next_attempt_at) VALUES (?,?,?,1,0)`);
  for (const kind of [10002, 10050]) pending.run(author, kind, '["wss://local.example/"]');
  await refreshProfileMetadata(author, own);
  expect(await loadLocalWriteRelays(author)).toEqual(['wss://local.example/']);
  expect(await loadAccountDmRelays(author)).toEqual(['wss://local.example/']);
  expect(own.onRoutingChanged).not.toHaveBeenCalled();
  mockFixture.sqlite.exec('DELETE FROM routing_settings_edits');
  own.isCurrent.mockReturnValueOnce(true).mockReturnValue(false);
  await refreshProfileMetadata(author, own);
  expect(mockFixture.sqlite.prepare('SELECT * FROM relay_lists').all()).toHaveLength(0);
  expect(own.onRoutingChanged).not.toHaveBeenCalled();
});

it('uses a key advertised only in the fresh inbox and retains newer verified message evidence', async () => {
  query.mockImplementation(async ({ filter, filters, relays }) =>
    events.filter(
      (event) =>
        matchFilters(filters ?? [filter], event) &&
        (event.kind !== 10044 || relays.includes('wss://dm1.example/')),
    ),
  );
  await refreshProfileMetadata(author);
  expect((await observedPeerKeyService.resolve(author))?.evidenceId).toBe(events[4].id);
  await observedPeerKeyService.rememberVerifiedSealKey({
    peerPubkey: author,
    encryptionPubkey: sealKey,
    evidenceId: 'b'.repeat(64),
    evidenceCreatedAt: 3000,
  });
  events[4] = snapshot(2)[4];
  await refreshProfileMetadata(author);
  expect(encryptionKeyWatcher.peekAnnouncement(author)?.eventId).toBe(events[4].id);
  expect((await observedPeerKeyService.resolve(author))?.encryptionPubkey).toBe(sealKey);
});

it('retains the last usable key and media servers on malformed keys and missing lists', async () => {
  await refreshProfileMetadata(author);
  const first = events[4];
  events[4] = finalizeEvent(
    { kind: 10044, tags: [['n', 'bad']], created_at: 10, content: '' },
    key,
  );
  events.pop();
  await refreshProfileMetadata(author);
  expect(encryptionKeyWatcher.peekAnnouncement(author)?.eventId).toBe(first.id);
  expect(await loadSenderMediaServers(author)).toEqual(['https://media1.example/']);
});

it('updates own published key and upload settings without replacing pending edits', async () => {
  const own = ownProfile();
  await refreshProfileMetadata(author, own);
  expect(await loadAccountMediaServers(author)).toEqual(['https://media1.example/']);
  expect((await getReplaceableEvent({ pubkey: author, kind: 10044 }))?.id).toBe(events[4].id);
  expect(own.onKeyAnnouncement).toHaveBeenCalledWith(expect.objectContaining({ id: events[4].id }));
  expect(await observedPeerKeyService.resolve(author)).toBeNull();
  mockFixture.sqlite
    .prepare(
      `INSERT INTO routing_settings_edits
    (account_pubkey,kind,urls,revision,next_attempt_at) VALUES (?,10063,?,1,0)`,
    )
    .run(author, '["https://local.example/"]');
  events = snapshot(2);
  source = 'wss://write2.example/';
  await refreshProfileMetadata(author, own);
  expect(await loadAccountMediaServers(author)).toEqual(['https://local.example/']);
  expect(await loadSenderMediaServers(author)).toEqual(['https://media2.example/']);
  expect(own.onKeyAnnouncement).toHaveBeenLastCalledWith(
    expect.objectContaining({ id: events[4].id }),
  );
  own.onKeyAnnouncement.mockClear();
  events = snapshot(1);
  source = 'wss://write2.example/';
  await refreshProfileMetadata(author, own);
  expect(own.onKeyAnnouncement).not.toHaveBeenCalled();
  expect((await getReplaceableEvent({ pubkey: author, kind: 10044 }))?.created_at).toBe(2);
});

it.each(['peer', 'self'])(
  'ignores a signed but unusable %s key without losing the working one',
  async (mode) => {
    const own = mode === 'self' ? ownProfile() : undefined;
    await refreshProfileMetadata(author, own);
    const original = events[4];
    own?.onKeyAnnouncement.mockClear();
    events[4] = finalizeEvent(
      { kind: 10044, created_at: 3, tags: [['n', '0'.repeat(64)]], content: '' },
      key,
    );
    await refreshProfileMetadata(author, own);
    if (own) {
      expect(own.onKeyAnnouncement).not.toHaveBeenCalled();
      expect((await getReplaceableEvent({ pubkey: author, kind: 10044 }))?.id).toBe(original.id);
    } else {
      expect(encryptionKeyWatcher.peekAnnouncement(author)?.eventId).toBe(original.id);
      expect((await observedPeerKeyService.resolve(author))?.evidenceId).toBe(original.id);
    }
  },
);

it.each(['peer', 'self'])(
  'selects a valid %s rotation even when another relay returns newer malformed announcements',
  async (mode) => {
    const own = mode === 'self' ? ownProfile() : undefined;
    await refreshProfileMetadata(author, own);
    const valid = snapshot(2)[4];
    const invalid = ['bad', '0'.repeat(64), 'A'.repeat(64)].map((n, i) =>
      finalizeEvent({ kind: 10044, created_at: i + 3, tags: [['n', n]], content: '' }, key),
    );
    const originalQuery = query.getMockImplementation()!;
    query.mockImplementation(async (opts) => {
      if (!opts.filter?.kinds?.includes(10044)) return originalQuery(opts);
      return [
        ...(opts.relays.includes(source) ? [valid] : []),
        ...(opts.relays.includes('wss://dm1.example/') ? invalid : []),
      ];
    });
    await refreshProfileMetadata(author, own);
    if (own) {
      expect(own.onKeyAnnouncement).toHaveBeenLastCalledWith(
        expect.objectContaining({ id: valid.id }),
      );
      expect((await getReplaceableEvent({ pubkey: author, kind: 10044 }))?.id).toBe(valid.id);
    } else {
      expect((await observedPeerKeyService.resolve(author))?.evidenceId).toBe(valid.id);
    }
  },
);

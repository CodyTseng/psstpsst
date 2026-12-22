import { getDevicePreference } from '@/services/preferences/device-preferences.service';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import {
  discoveryEntries,
  ApplicationDiscovery,
  cacheApplicationAddress,
  getDiscoveryStore,
} from '../discovery';
import { queryApplicationCatalogue } from '../catalogue-relays';
import { ApplicationNetwork } from '@/services/applications/network';

jest.mock('@/services/preferences/device-preferences.service', () => ({
  getDevicePreference: jest.fn(async () => null),
  setDevicePreference: jest.fn(async () => {}),
}));
jest.mock('../application-cache', () => ({ cacheApplicationEvent: jest.fn(async () => {}) }));
jest.mock('@/services/applications/network', () => ({ ApplicationNetwork: jest.fn() }));
const secret = generateSecretKey();
const manifest = (kind: number, created_at = 1) =>
  finalizeEvent(
    {
      kind,
      created_at,
      content: 'Description',
      tags: [
        ...(kind === 15128 ? [] : [['d', 'demo']]),
        ['title', 'Demo'],
        ['path', '/index.html', 'a'.repeat(64)],
        ['server', 'https://media.example/'],
      ],
    },
    secret,
  );

it('verifies manifests, deduplicates addresses and keeps the newest version', async () => {
  const older = manifest(35130),
    newer = manifest(35130, 2),
    named = manifest(35128),
    root = manifest(15128);
  const apps = await discoveryEntries([
    older,
    newer,
    named,
    root,
    { ...newer, content: 'forged' },
    manifest(1),
  ]);
  expect(apps).toHaveLength(3);
  expect(apps[0].manifest?.id).toBe(newer.id);
  expect(apps.every((app) => app.lastUsedAt === null && app.desktopPosition === null)).toBe(true);
  expect(apps.map((app) => app.kind).sort()).toEqual(['napp', 'nsite', 'nsite']);
});

it.each([15129, 35129])('discovers napplet kind %s with its verified release', async (kind) => {
  const event = finalizeEvent(
    {
      kind,
      created_at: 1,
      content: 'A mini app',
      tags: [
        ...(kind === 35129 ? [['d', 'demo']] : []),
        ['x', 'a'.repeat(64)],
        ['title', 'Mini app'],
        ['server', 'https://media.example/'],
      ],
    },
    secret,
  );
  const apps = await discoveryEntries([event]);
  expect(apps).toHaveLength(1);
  expect(apps[0].kind).toBe('napplet');
  expect(apps[0].release?.event.id).toBe(event.id);
});

const withRequirements = (
  event: ReturnType<typeof manifest>,
  required: string[],
  optional: string[] = [],
) =>
  finalizeEvent(
    {
      ...event,
      tags: [
        ...event.tags,
        ...required.map((domain) => [event.kind === 35129 ? 'R' : 'requires', domain]),
        ...optional.map((domain) => ['O', domain]),
      ],
    },
    secret,
  );

it('excludes unsupported required capabilities while retaining optional capabilities and nsites', async () => {
  const supported = [
    withRequirements(manifest(35130), ['storage', 'ui']),
    withRequirements(uniqueManifest(35129, 2), ['shell'], ['future-api']),
    withRequirements(manifest(35128), ['future-api']),
  ];
  const unsupported = [
    withRequirements(manifest(35130, 3), ['future-api']),
    withRequirements(uniqueManifest(35129, 4, 'app-2'), ['future-api']),
  ];
  const entries = await discoveryEntries([...supported, ...unsupported]);
  // Unsupported newer releases must not expose an older launchable release.
  expect(entries.map((entry) => entry.manifest!.id)).toEqual([supported[2].id]);
  for (const event of supported) expect(await discoveryEntries([event])).toHaveLength(1);
  for (const event of unsupported) expect(await discoveryEntries([event])).toEqual([]);
});

it('excludes signed snapshots while retaining the updating application with the same content', async () => {
  const tags = [
    ['x', 'a'.repeat(64)],
    ['title', 'Mini app'],
  ];
  const snapshot = finalizeEvent(
    { kind: 5129, created_at: 2, content: 'A mini app', tags },
    secret,
  );
  const app = finalizeEvent(
    { kind: 35129, created_at: 1, content: 'A mini app', tags: [['d', 'demo'], ...tags] },
    secret,
  );
  const entries = await discoveryEntries([snapshot, app]);
  expect(entries.map((entry) => entry.manifest?.id)).toEqual([app.id]);
});

it('queries each format only on its dedicated relays and rejects results from the wrong source', async () => {
  const napp = manifest(35130),
    nsite = manifest(35128);
  const query = jest.fn().mockResolvedValue({ events: [napp, nsite], incomplete: false });
  const result = await queryApplicationCatalogue({ query } as unknown as ApplicationNetwork);
  expect(query.mock.calls).toEqual([
    [['wss://relay.nostrapps.com/'], [{ kinds: [35130], limit: 200 }]],
    [['wss://relay.napplet.soy/'], [{ kinds: [15129, 35129], limit: 200 }]],
    [['wss://relay.nsite.lol/', 'wss://relay.nosto.re/'], [{ kinds: [15128, 35128], limit: 200 }]],
  ]);
  expect(result).toMatchObject({ events: [napp, nsite], incomplete: false });
});

it.each(['reject', 'error', 'incomplete'])(
  'retains other formats when one catalogue source reports %s',
  async (failure) => {
    const napp = manifest(35130),
      nsite = manifest(35128);
    const query = jest.fn().mockResolvedValueOnce({ events: [napp], incomplete: false });
    if (failure === 'reject') query.mockRejectedValueOnce(new Error('offline'));
    else
      query.mockResolvedValueOnce({
        events: [],
        incomplete: true,
        ...(failure === 'error' ? { error: 'network-error' } : {}),
      });
    query.mockResolvedValueOnce({ events: [nsite], incomplete: false });
    expect(
      await queryApplicationCatalogue({ query } as unknown as ApplicationNetwork),
    ).toMatchObject({ events: [napp, nsite], incomplete: true });
    expect(query).toHaveBeenCalledTimes(3);
  },
);

it('reports total catalogue failure without querying fallback relays', async () => {
  const query = jest.fn().mockRejectedValue(new Error('offline'));
  await expect(
    queryApplicationCatalogue({ query } as unknown as ApplicationNetwork),
  ).rejects.toThrow('catalogue-unavailable');
  expect(query).toHaveBeenCalledTimes(3);
});

const uniqueManifest = (kind: number, time: number, name = `app-${time}`) =>
  finalizeEvent(
    {
      kind,
      created_at: time,
      content: 'Description',
      tags: [
        ['d', name],
        ...(kind === 35129 ? [['x', 'a'.repeat(64)]] : [['path', '/index.html', 'a'.repeat(64)]]),
      ],
    },
    secret,
  );
const nappRelay = 'wss://relay.nostrapps.com/';
const nappletRelay = 'wss://relay.napplet.soy/';
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup(data: Record<string, ReturnType<typeof manifest>[]>) {
  const query = jest.fn(
    async ([relay]: string[], [filter]: { kinds: number[]; limit: number; until?: number }[]) => ({
      events: (data[relay] ?? [])
        .filter(
          (event) =>
            filter.kinds.includes(event.kind) &&
            (filter.until === undefined || event.created_at <= filter.until),
        )
        .sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id))
        .slice(0, filter.limit),
      incomplete: false,
    }),
  );
  const destroy = jest.fn();
  jest
    .mocked(ApplicationNetwork)
    .mockImplementation(() => ({ query, destroy }) as unknown as ApplicationNetwork);
  return { query, destroy, discovery: new ApplicationDiscovery() };
}

it('fills pages and advances the healthy relay cursor when the other directory is down', async () => {
  const unsupported = withRequirements(uniqueManifest(35129, 100), ['future-api']);
  const apps = Array.from({ length: 42 }, (_, i) => uniqueManifest(35129, 90 - i));
  const { discovery, query } = setup({ [nappletRelay]: apps });
  query.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({
    events: [unsupported, ...apps.slice(0, 25)],
    incomplete: false,
  });

  await discovery.load('account');
  expect(discovery.store.getState()).toMatchObject({ error: false, hasMore: true });
  expect(discovery.store.getState().visibleEntries).toHaveLength(20);
  await discovery.loadMore('account');
  expect(query.mock.calls[2].slice(0, 2)).toEqual([
    [nappletRelay],
    [{ kinds: [15129, 35129], limit: 200, until: 66 }],
  ]);
  expect(discovery.store.getState().visibleEntries).toHaveLength(40);
  await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries.map((app) => app.manifest!.id)).toEqual(
    apps.map((event) => event.id),
  );
  expect(discovery.store.getState().hasMore).toBe(false);
  expect(query.mock.calls.filter(([[relay]]) => relay === nappRelay)).toHaveLength(1);

  await discovery.load('account', true);
  expect(query.mock.calls.filter(([[relay]]) => relay === nappRelay)).toHaveLength(2);
  expect(discovery.store.getState().error).toBe(false);
});

it('keeps paging the other directory after a relay goes offline on its second request', async () => {
  const recent = Array.from({ length: 20 }, (_, i) => uniqueManifest(35129, 100 - i));
  const older = Array.from({ length: 25 }, (_, i) => uniqueManifest(35130, 50 - i));
  const { discovery, query } = setup({ [nappletRelay]: recent, [nappRelay]: older });
  await discovery.load('account');
  query.mockResolvedValueOnce({ events: [], incomplete: true });
  await discovery.loadMore('account');
  expect(query.mock.calls[2][0]).toEqual([nappletRelay]);
  expect(discovery.store.getState()).toMatchObject({ error: false, hasMore: true, queryPages: 2 });
  await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries.map((app) => app.manifest!.id)).toEqual(
    [...recent, ...older].map((event) => event.id),
  );
  expect(discovery.store.getState()).toMatchObject({ hasMore: false, error: true });
});

it('fills visible pages with supported applications and filters the searchable catalogue', async () => {
  const unsupported = Array.from({ length: 25 }, (_, i) =>
    withRequirements(uniqueManifest(35130, 1000 - i), ['future-api']),
  );
  const supported = Array.from({ length: 25 }, (_, i) => uniqueManifest(35130, 900 - i));
  const { discovery } = setup({ [nappRelay]: [...unsupported, ...supported] });
  await discovery.load('account');
  expect(discovery.store.getState().visibleEntries.map((app) => app.manifest!.id)).toEqual(
    supported.slice(0, 20).map((event) => event.id),
  );
  expect(discovery.store.getState().entries.map((app) => app.manifest!.id)).toEqual(
    supported.map((event) => event.id),
  );
  await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries.map((app) => app.manifest!.id)).toEqual(
    supported.map((event) => event.id),
  );
});

it('does not revive an older supported release from a later relay page', async () => {
  const newer = withRequirements(uniqueManifest(35130, 1000, 'same-app'), ['future-api']);
  const other = Array.from({ length: 200 }, (_, i) => uniqueManifest(35130, 999 - i));
  const older = uniqueManifest(35130, 700, 'same-app');
  const { discovery } = setup({ [nappRelay]: [newer, ...other, older] });
  await discovery.load('account');
  for (let i = 0; i < 12 && discovery.store.getState().hasMore; i++)
    await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries).toHaveLength(200);
  expect(discovery.store.getState().entries).toHaveLength(200);
  expect(
    discovery.store.getState().visibleEntries.some((app) => app.manifest!.id === older.id),
  ).toBe(false);
});

it('reveals 20 entries at a time from memory before requesting the next relay page', async () => {
  const events = Array.from({ length: 225 }, (_, i) => uniqueManifest(35130, 1000 - i));
  const { query, discovery } = setup({ [nappRelay]: events });
  await discovery.load('account');
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[0].slice(0, 2)).toEqual([[nappRelay], [{ kinds: [35130], limit: 200 }]]);
  expect(query.mock.calls[1][1]).toEqual([{ kinds: [15129, 35129], limit: 200 }]);

  expect(discovery.store.getState().visibleEntries).toHaveLength(20);
  expect(discovery.store.getState().entries).toHaveLength(200);
  expect(discovery.store.getState().queryPages).toBe(2);
  for (let i = 0; i < 9; i++) await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries).toHaveLength(200);
  expect(discovery.store.getState().queryPages).toBe(2);
  expect(query).toHaveBeenCalledTimes(2);
  await discovery.loadMore('account');
  expect(query.mock.calls[2].slice(0, 2)).toEqual([
    [nappRelay],
    [{ kinds: [35130], limit: 200, until: 801 }],
  ]);
  expect(discovery.store.getState().visibleEntries).toHaveLength(220);
  await discovery.loadMore('account');
  expect(discovery.store.getState()).toMatchObject({ hasMore: false, error: false });
  expect(discovery.store.getState().visibleEntries.map((app) => app.manifest!.id)).toEqual(
    events.map((event) => event.id),
  );
  const requests = query.mock.calls.length;
  await discovery.loadMore('account');
  expect(query).toHaveBeenCalledTimes(requests);
});

it('merges independent relay histories in descending time order without skipping a busy source', async () => {
  const busy = Array.from({ length: 210 }, (_, i) => uniqueManifest(35130, 1000 - i));
  const older = Array.from({ length: 25 }, (_, i) => uniqueManifest(35129, 500 - i));
  const { discovery } = setup({ [nappRelay]: busy, [nappletRelay]: older });
  await discovery.load('account');
  for (let i = 0; i < 14 && discovery.store.getState().hasMore; i++)
    await discovery.loadMore('account');
  const ids = discovery.store.getState().visibleEntries.map((app) => app.manifest!.id);
  expect(ids).toEqual([...busy, ...older].map((event) => event.id));
  expect(new Set(ids).size).toBe(235);
});

it('keeps only the newest release of an application across relay pages', async () => {
  const newer = uniqueManifest(35130, 1000, 'same-app');
  const entries = Array.from({ length: 200 }, (_, i) => uniqueManifest(35130, 999 - i));
  const older = uniqueManifest(35130, 700, 'same-app');
  const { discovery } = setup({ [nappRelay]: [newer, ...entries, older] });
  await discovery.load('account');
  for (let i = 0; i < 11 && discovery.store.getState().hasMore; i++)
    await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries).toHaveLength(201);
  expect(
    discovery.store.getState().visibleEntries.some((app) => app.manifest!.id === older.id),
  ).toBe(false);
});

it('uses inclusive time cursors without dropping a partially fetched timestamp boundary', async () => {
  const events = Array.from({ length: 205 }, (_, i) =>
    uniqueManifest(35130, i < 199 ? 1000 - i : 500, `boundary-${i}`),
  );
  const { discovery } = setup({ [nappRelay]: events });
  await discovery.load('account');
  for (let i = 0; i < 11 && discovery.store.getState().hasMore; i++)
    await discovery.loadMore('account');
  expect(new Set(discovery.store.getState().visibleEntries.map((app) => app.manifest!.id))).toEqual(
    new Set(events.map((event) => event.id)),
  );
});

it('stops at a saturated timestamp boundary instead of skipping undiscovered events or looping', async () => {
  const events = Array.from({ length: 210 }, (_, i) =>
    uniqueManifest(35130, 800, `same-second-${i}`),
  );
  const { query, discovery } = setup({ [nappRelay]: events });
  await discovery.load('account');
  for (let i = 0; i < 10; i++) await discovery.loadMore('account');
  expect(discovery.store.getState()).toMatchObject({ error: true, hasMore: false });
  expect(discovery.store.getState().visibleEntries).toHaveLength(200);
  expect(query).toHaveBeenCalledTimes(3);
});

it('shares in-flight reads, caches the visible page and preserves content after a failed refresh', async () => {
  const { query, destroy, discovery } = setup({ [nappRelay]: [uniqueManifest(35130, 100)] });
  let resolve!: (value: { events: ReturnType<typeof manifest>[]; incomplete: boolean }) => void;
  query.mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const first = discovery.load('account');
  expect(discovery.load('account')).toBe(first);
  expect(discovery.loadMore('account')).toBe(first);
  while (!resolve) await flush();
  resolve({ events: [uniqueManifest(35130, 100)], incomplete: false });
  await first;
  const requests = query.mock.calls.length;
  await discovery.load('account');
  expect(query).toHaveBeenCalledTimes(requests);
  query.mockRejectedValue(new Error('offline'));
  await discovery.load('account', true);
  expect(discovery.store.getState()).toMatchObject({ loaded: true, loading: false, error: true });
  expect(discovery.store.getState().visibleEntries).toHaveLength(1);
  expect(destroy).toHaveBeenCalledTimes(2);
});

it('queues and deduplicates an explicit refresh behind an in-flight read', async () => {
  const old = uniqueManifest(35130, 100);
  const latest = uniqueManifest(35130, 200);
  const data = { [nappRelay]: [old] };
  const { query, discovery } = setup(data);
  let finish!: (value: { events: ReturnType<typeof manifest>[]; incomplete: boolean }) => void;
  query.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const initial = discovery.load('account');
  const refresh = discovery.load('account', true);
  expect(refresh).not.toBe(initial);
  expect(discovery.load('account', true)).toBe(refresh);
  expect(discovery.loadMore('account')).toBe(refresh);
  while (!finish) await flush();
  data[nappRelay] = [latest, old];
  finish({ events: [old], incomplete: false });
  await initial;
  await refresh;
  expect(query.mock.calls.filter(([, [filter]]) => filter.until === undefined)).toHaveLength(4);
  expect(discovery.store.getState().visibleEntries[0].manifest!.id).toBe(latest.id);
});

it('restarts cursors and the 20-entry window when explicitly refreshed', async () => {
  const data = {
    [nappRelay]: Array.from({ length: 60 }, (_, i) => uniqueManifest(35130, 1000 - i)),
  };
  const { query, discovery } = setup(data);
  await discovery.load('account');
  const first = discovery.loadMore('account');
  expect(discovery.loadMore('account')).toBe(first);
  await first;
  expect(discovery.store.getState().visibleEntries).toHaveLength(40);
  data[nappRelay].push(uniqueManifest(35130, 2000));
  await discovery.load('account', true);
  expect(discovery.store.getState().visibleEntries).toHaveLength(20);
  expect(discovery.store.getState().visibleEntries[0].manifest!.created_at).toBe(2000);
  expect(query.mock.calls.slice(-2).every(([, filters]) => filters[0].until === undefined)).toBe(
    true,
  );
});

it('queries only the napps relay and kind, including after a refresh', async () => {
  const { query } = setup({
    [nappRelay]: Array.from({ length: 20 }, (_, i) => uniqueManifest(35130, 100 - i)),
  });
  const napps = new ApplicationDiscovery('napps');
  await napps.load('account');
  expect(query.mock.calls.map((call) => call.slice(0, 2))).toEqual([
    [[nappRelay], [{ kinds: [35130], limit: 200 }]],
  ]);
  await napps.load('account', true);
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1].slice(0, 2)).toEqual([[nappRelay], [{ kinds: [35130], limit: 200 }]]);
});

it('keeps napps pagination, refreshes and failures independent of the full catalogue', async () => {
  const events = Array.from({ length: 225 }, (_, i) => uniqueManifest(35130, 1000 - i));
  const { query, discovery: all } = setup({
    [nappRelay]: events,
    [nappletRelay]: [uniqueManifest(35129, 1100)],
  });
  await all.load('account');
  const full = all.store.getState();
  expect(full.visibleEntries[0].kind).toBe('napplet');
  const napps = new ApplicationDiscovery('napps');
  const start = query.mock.calls.length;
  await napps.load('account');
  for (let i = 0; i < 10; i++) await napps.loadMore('account');
  expect(napps.store.getState().visibleEntries).toHaveLength(220);
  expect(query.mock.calls.slice(start).map((call) => call.slice(0, 2))).toEqual([
    [[nappRelay], [{ kinds: [35130], limit: 200 }]],
    [[nappRelay], [{ kinds: [35130], limit: 200, until: 801 }]],
  ]);
  expect(all.store.getState()).toBe(full);
  const requests = query.mock.calls.length;
  await all.load('account');
  expect(query).toHaveBeenCalledTimes(requests);
  await all.loadMore('account');
  expect(all.store.getState().visibleEntries).toHaveLength(40);
  expect(napps.store.getState().visibleEntries).toHaveLength(220);
  const continued = all.store.getState();
  query.mockRejectedValue(new Error('offline'));
  await napps.load('account', true);
  expect(napps.store.getState().error).toBe(true);
  expect(all.store.getState()).toBe(continued);
});

it('shares exact-address metadata without merging discovery catalogues', async () => {
  const all = getDiscoveryStore();
  const napps = getDiscoveryStore('napps');
  const fullEntries = all.getState().entries;
  const nappEntries = napps.getState().entries;
  const [entry] = await discoveryEntries([uniqueManifest(35130, 100)]);
  cacheApplicationAddress('account', entry);
  expect(all.getState().addressCache).toBe(napps.getState().addressCache);
  expect(napps.getState().addressCache).toMatchObject({ account: 'account', entries: [entry] });
  expect(all.getState().entries).toBe(fullEntries);
  expect(napps.getState().entries).toBe(nappEntries);
});

it('returns control after three remote pages of invalid manifests without exhausting the shared timeline', async () => {
  const invalid = Array.from({ length: 610 }, (_, index) =>
    finalizeEvent(
      { kind: 35130, created_at: 1000 - index, content: '', tags: [['d', `invalid-${index}`]] },
      secret,
    ),
  );
  const valid = uniqueManifest(35130, 1, 'valid-after-invalid-pages');
  const { query } = setup({ [nappRelay]: [...invalid, valid] });
  const discovery = new ApplicationDiscovery('napps');
  await discovery.load('account');
  expect(query).toHaveBeenCalledTimes(3);
  expect(discovery.store.getState()).toMatchObject({
    queryPages: 3,
    visibleEntries: [],
    hasMore: true,
    error: false,
  });
  await discovery.loadMore('account');
  expect(discovery.store.getState().visibleEntries.map((app) => app.manifest?.id)).toEqual([
    valid.id,
  ]);
});

it('allows the next page to start as soon as the store publishes idle', async () => {
  const { discovery } = setup({
    [nappRelay]: Array.from({ length: 80 }, (_, i) => uniqueManifest(35130, 1000 - i)),
  });
  await discovery.load('account');
  let next: Promise<void> | undefined;
  let requested = false;
  const detach = discovery.store.subscribe((state, before) => {
    if (before.loadingMore && !state.loadingMore && !requested) {
      requested = true;
      next = discovery.loadMore('account');
    }
  });
  try {
    await discovery.loadMore('account');
    await next;
    expect(discovery.store.getState().visibleEntries).toHaveLength(60);
  } finally {
    detach();
  }
});

it('publishes idle only after a queued refresh releases ownership, allowing automatic pagination to continue', async () => {
  const events = Array.from({ length: 60 }, (_, i) => uniqueManifest(35130, 1000 - i));
  const { query, discovery } = setup({ [nappRelay]: events });
  let finish!: (value: { events: typeof events; incomplete: boolean }) => void;
  query.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const first = discovery.load('account');
  const refresh = discovery.load('account', true);
  let next: Promise<void> | undefined;
  let requested = false;
  const detach = discovery.store.subscribe((state, before) => {
    if (
      (before.loading || before.loadingMore) &&
      !state.loading &&
      !state.loadingMore &&
      !requested
    ) {
      requested = true;
      next = discovery.loadMore('account');
    }
  });
  try {
    while (!finish) await flush();
    finish({ events, incomplete: false });
    await first;
    await refresh;
    await next;
    expect(discovery.store.getState().visibleEntries).toHaveLength(40);
    expect(discovery.store.getState()).toMatchObject({ loading: false, loadingMore: false });
  } finally {
    detach();
  }
});

it('switches both format sources and clears the previous catalogue even when the new source fails', async () => {
  const { discovery, query } = setup({ [nappRelay]: [uniqueManifest(35130, 10)] });
  await discovery.load('account');
  expect(discovery.store.getState().entries).toHaveLength(1);
  jest
    .mocked(getDevicePreference)
    .mockImplementation(async (key) =>
      JSON.stringify([
        key.endsWith('.napp') ? 'wss://custom-napp.example/' : 'wss://custom-napplet.example/',
      ]),
    );
  try {
    query.mockClear();
    await discovery.load('account', true);
    expect(query.mock.calls.map((call) => call[0])).toEqual([
      ['wss://custom-napp.example/'],
      ['wss://custom-napplet.example/'],
    ]);
    expect(discovery.store.getState()).toMatchObject({
      entries: [],
      visibleEntries: [],
      loaded: true,
    });
    query.mockRejectedValue(new Error('offline'));
    await discovery.load('account', true);
    expect(discovery.store.getState()).toMatchObject({
      entries: [],
      visibleEntries: [],
      error: true,
    });
  } finally {
    jest.mocked(getDevicePreference).mockImplementation(async () => null);
  }
});

it.each([false, true])(
  'replays source invalidations during a queued refresh (failed refresh: %s)',
  async (failRefresh) => {
    const { discovery, query } = setup({});
    const customNapp = 'wss://custom-napp.example/';
    const customNapplet = 'wss://latest-napplet.example/';
    const latest = uniqueManifest(35129, 50);
    const sources = { napp: nappRelay, napplet: nappletRelay };
    let releaseInitial!: () => void;
    let releaseRefresh!: () => void;
    const initialGate = new Promise<void>((resolve) => {
      releaseInitial = resolve;
    });
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let startInitial!: () => void;
    let startRefresh!: () => void;
    const initialStarted = new Promise<void>((resolve) => {
      startInitial = resolve;
    });
    const refreshStarted = new Promise<void>((resolve) => {
      startRefresh = resolve;
    });
    let heldRefresh = false;
    query.mockImplementation(async ([relay], [filter]) => {
      if (relay === nappRelay) {
        startInitial();
        await initialGate;
      }
      if (relay === customNapp && !heldRefresh) {
        heldRefresh = true;
        startRefresh();
        await refreshGate;
        if (failRefresh) throw new Error('offline');
      }
      return {
        events: relay === customNapplet && filter.until === undefined ? [latest] : [],
        incomplete: false,
      };
    });
    jest
      .mocked(getDevicePreference)
      .mockImplementation(async (key) =>
        JSON.stringify([key.endsWith('.napp') ? sources.napp : sources.napplet]),
      );
    try {
      const initial = discovery.load('account');
      await initialStarted;
      sources.napp = customNapp;
      discovery.refreshSources('account');
      const queued = discovery.load('account', true);
      releaseInitial();
      await initial;
      await refreshStarted;
      sources.napplet = 'wss://intermediate.example/';
      discovery.refreshSources('account');
      sources.napplet = customNapplet;
      discovery.refreshSources('account');
      releaseRefresh();
      await queued;
      await discovery.load('account');
      expect(query.mock.calls.filter((call) => call[0][0] === customNapp)).toHaveLength(2);
      expect(
        query.mock.calls.filter(
          (call) => call[0][0] === customNapplet && call[1][0].until === undefined,
        ),
      ).toHaveLength(1);
      expect(query.mock.calls.some((call) => call[0][0] === 'wss://intermediate.example/')).toBe(
        false,
      );
      expect(discovery.store.getState().visibleEntries.map((app) => app.manifest?.id)).toEqual([
        latest.id,
      ]);
      expect(discovery.store.getState()).toMatchObject({
        loading: false,
        loadingMore: false,
        error: false,
      });
    } finally {
      releaseInitial();
      releaseRefresh();
      jest.mocked(getDevicePreference).mockImplementation(async () => null);
    }
  },
);

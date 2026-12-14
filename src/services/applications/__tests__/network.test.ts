import type { Event } from 'nostr-tools';
import type {
  ManagedSubscribeOptions,
  QueryRelayResult,
} from '@/services/relay/managed-relay-pool';
import { DEFAULT_EOSE_TIMEOUT_MS } from '@/services/relay/relay-read';
import { DISCOVERY_RELAYS } from '@/lib/nostr/relay-url';
import { ApplicationNetwork, relayUrls } from '@/services/applications/network';

jest.mock('@/lib/platform', () => ({ IS_ANDROID: true }));
jest.mock('@/services/relay/relay-pool', () => ({ verifyEventNativeFirst: jest.fn() }));
jest.mock('@/services/account/account-access', () => ({ buildSigner: jest.fn() }));
jest.mock('@/platform', () => ({
  platform: {
    appState: { currentState: () => 'active', addChangeListener: () => () => {} },
    networkState: {
      addStateListener: () => () => {},
      getState: async () => ({ isConnected: true, isInternetReachable: true }),
    },
    backgroundMessaging: { isAvailable: () => false },
  },
}));

const author = 'a'.repeat(64);
const relay = 'wss://publisher.example/';

it('preserves explicit relay lists beyond the former eight-relay cap', () => {
  const urls = Array.from({ length: 30 }, (_, i) => `wss://relay-${i}.example/`);
  expect(relayUrls(urls)).toEqual(urls);
});

it('defaults generic relay queries to public discovery relays', () => {
  expect(relayUrls(undefined)).toEqual(DISCOVERY_RELAYS);
  expect(relayUrls(undefined)).not.toContain('wss://relay.napplet.soy/');
});

it.each(['missing', 'failed'] as const)(
  'falls back to public relays when account routes are %s',
  async (status) => {
    const network = new ApplicationNetwork(author);
    jest.spyOn(network, 'replaceable').mockImplementation(async () => {
      if (status === 'failed') throw new Error('network-error');
      return null;
    });
    try {
      expect(await network.routes([author], 'write')).toEqual(DISCOVERY_RELAYS);
      expect(await network.routes([author], 'read')).toEqual(DISCOVERY_RELAYS);
      expect(await network.routes([], 'write')).toEqual(DISCOVERY_RELAYS);
      expect(await network.outboxRoutes([author], new AbortController().signal)).toEqual(
        new Map(DISCOVERY_RELAYS.map((url) => [url, [author]])),
      );
    } finally {
      network.destroy();
    }
  },
);

it('queries every requested relay and returns more than 500 events', async () => {
  const network = new ApplicationNetwork('account');
  const urls = Array.from({ length: 30 }, (_, i) => `wss://relay-${i}.example/`);
  const query = jest.spyOn(network.pool, 'query').mockImplementation(async (options) => {
    for (let i = 0; i < 600; i++)
      options.onEvent?.({ id: String(i), kind: 1, tags: [], content: '' } as unknown as Event);
    return {
      events: [],
      status: 'complete' as const,
      relays: urls.map((url) => ({ url, status: 'eose' as const, received: 20 })),
    };
  });
  try {
    const received = jest.fn();
    const result = await network.query(
      urls,
      [{ kinds: [1], limit: 100000 }],
      undefined,
      undefined,
      10000,
      received,
    );
    expect(query.mock.calls[0][0].relays).toEqual(urls);
    expect(result.events).toHaveLength(600);
    expect(result.incomplete).toBe(false);
    expect(received).toHaveBeenCalledTimes(600);
  } finally {
    network.destroy();
  }
});

it('fetches relay metadata for every outbox author before producing grouped routes', async () => {
  const network = new ApplicationNetwork('account');
  const authors = Array.from({ length: 150 }, (_, i) => i.toString(16).padStart(64, '0'));
  const lookup = jest.spyOn(network, 'replaceable').mockImplementation(
    async () =>
      ({
        tags: [
          ['r', 'wss://shared-a.example/'],
          ['r', 'wss://shared-b.example/'],
        ],
      }) as Event,
  );
  try {
    const groups = await network.outboxRoutes(authors, new AbortController().signal);
    expect(lookup).toHaveBeenCalledTimes(150);
    expect([...groups.values()]).toEqual([authors, authors]);
  } finally {
    network.destroy();
  }
});

it.each([
  [{ url: relay, status: 'eose', received: 0 }, false, undefined],
  [{ url: relay, status: 'eose', received: 0, reason: 'auth-required: sign in' }, true, undefined],
  [{ url: relay, status: 'eose', received: 0, reason: 'query timed out' }, true, undefined],
  [
    { url: relay, status: 'connection-failed', received: 0, reason: 'TLS failed' },
    true,
    'network-error',
  ],
] as [QueryRelayResult, boolean, string | undefined][])(
  'shares transport completion while preserving strict read completeness',
  async (result, incomplete, error) => {
    const network = new ApplicationNetwork('account');
    let subscription!: ManagedSubscribeOptions;
    const close = jest.fn();
    jest.spyOn(network.pool, 'subscribe').mockImplementation((options) => {
      subscription = options;
      return close;
    });
    try {
      const pending = network.query(
        [relay],
        [{ authors: [author], kinds: [35129], '#d': ['App/应用'], limit: 1 }],
      );
      subscription.onEnd?.([result]);
      await expect(pending).resolves.toEqual({
        events: [],
        eventRelays: new Map(),
        incomplete,
        error,
      });
      expect(close).toHaveBeenCalled();
    } finally {
      network.destroy();
    }
  },
);

it.each(['eose', 'connection-failed'] as const)(
  'preserves events from a hinted relay when another relay reports %s',
  async (status) => {
    const network = new ApplicationNetwork('account');
    const subscriptions = new Map<string, ManagedSubscribeOptions>();
    jest.spyOn(network.pool, 'subscribe').mockImplementation((options) => {
      subscriptions.set(options.relays[0], options);
      return () => {};
    });
    const event = {
      id: 'b'.repeat(64),
      pubkey: author,
      kind: 35129,
      created_at: 100,
      content: 'App',
      tags: [['d', 'App/应用']],
      sig: 'c'.repeat(128),
    } as Event;
    try {
      const pending = network.query(
        [relay, 'wss://market.example/'],
        [{ authors: [author], kinds: [35129], '#d': ['App/应用'], limit: 1 }],
      );
      const publisher = subscriptions.get(relay)!;
      publisher.onEvent({ ...event, id: 'd'.repeat(64), tags: [['d', 'app/应用']] }, relay);
      publisher.onEvent(event, relay);
      publisher.onEnd?.([{ url: relay, status: 'eose', received: 1 }]);
      subscriptions
        .get('wss://market.example/')!
        .onEnd?.([{ url: 'wss://market.example/', status, received: 0 }]);
      await expect(pending).resolves.toMatchObject({
        events: [event],
        eventRelays: new Map([[event.id, [relay]]]),
        incomplete: status !== 'eose',
        error: undefined,
      });
      expect(publisher.filters).toEqual([
        { authors: [author], kinds: [35129], '#d': ['App/应用'], limit: 1 },
      ]);
    } finally {
      network.destroy();
    }
  },
);

it.each([undefined, 1200])(
  'delegates the EOSE deadline to the managed query (%s)',
  async (timeout) => {
    jest.useFakeTimers();
    const network = new ApplicationNetwork('account');
    let finish!: (result: Awaited<ReturnType<typeof network.pool.query>>) => void;
    const query = jest.spyOn(network.pool, 'query').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    try {
      const expectedTimeout = timeout ?? DEFAULT_EOSE_TIMEOUT_MS;
      const settled = jest.fn();
      const pending = network.query([relay], [{ kinds: [1] }], undefined, undefined, timeout);
      void pending.then(settled);
      expect(query.mock.calls[0][0].timeoutMs).toBe(expectedTimeout);
      // Queueing, connection setup and AUTH must not consume the physical REQ deadline.
      await jest.advanceTimersByTimeAsync(expectedTimeout + 5000);
      expect(settled).not.toHaveBeenCalled();
      expect(query.mock.calls[0][0].abort?.aborted).toBe(false);
      finish({
        events: [],
        status: 'complete',
        relays: [{ url: relay, status: 'eose', received: 0, reason: 'query timed out' }],
      });
      await expect(pending).resolves.toMatchObject({
        events: [],
        incomplete: true,
        error: undefined,
      });
    } finally {
      network.destroy();
      jest.useRealTimers();
    }
  },
);

it.each([false, true])(
  'cancels active queries without closing the shared pool (AUTH-capable: %s)',
  async (authCapable) => {
    const network = new ApplicationNetwork('account');
    const caller = new AbortController();
    let subscription!: ManagedSubscribeOptions;
    const close = jest.fn();
    jest.spyOn(network.pool, 'subscribe').mockImplementation((options) => {
      subscription = options;
      options.abort?.addEventListener(
        'abort',
        () =>
          options.onEnd?.([{ url: relay, status: 'closed', received: 0, reason: 'query aborted' }]),
        { once: true },
      );
      return close;
    });
    try {
      const auth = authCapable ? jest.fn(async () => ({}) as Event) : undefined;
      const pending = network.query([relay], [{ kinds: [1] }], caller.signal, auth);
      expect(subscription.signAuth).toBe(auth);
      const rejected = expect(pending).rejects.toThrow();
      caller.abort();
      await rejected;
      expect(subscription.abort?.aborted).toBe(true);
      expect(close).toHaveBeenCalled();
    } finally {
      network.destroy();
    }
  },
);

it('discovers NIP-65 on metadata relays and returns only safe write or unmarked destinations', async () => {
  const network = new ApplicationNetwork('account');
  const event = {
    id: 'b'.repeat(64),
    pubkey: author,
    kind: 10002,
    created_at: 100,
    content: '',
    sig: 'c'.repeat(128),
    tags: [
      ['r', 'wss://read-only.example', 'read'],
      ['r', 'wss://write.example', 'write'],
      ['r', 'wss://unmarked.example'],
      ['r', 'wss://write.example/', 'write'],
      ['r', 'https://invalid.example'],
      ['r', 'wss://127.0.0.1'],
    ],
  } as Event;
  const query = jest
    .spyOn(network, 'query')
    .mockResolvedValue({ events: [event], incomplete: false });
  try {
    expect(await network.publisherRelays(author)).toEqual([
      'wss://write.example/',
      'wss://unmarked.example/',
    ]);
    expect(query.mock.calls[0][0]).toEqual(DISCOVERY_RELAYS);
    expect(query.mock.calls[0][1]).toEqual([{ authors: [author], kinds: [10002], limit: 1 }]);
    await network.publisherRelays(author);
    expect(query).toHaveBeenCalledTimes(1);
  } finally {
    network.destroy();
  }
});

it('coalesces publisher relay-list lookups before resolving author routes', async () => {
  const network = new ApplicationNetwork('account'),
    other = 'b'.repeat(64);
  const events = [author, other].map(
    (pubkey, index) =>
      ({
        id: String(index + 1).repeat(64),
        pubkey,
        kind: 10002,
        created_at: 100,
        content: '',
        sig: 'c'.repeat(128),
        tags: [['r', `wss://author-${index}.example/`]],
      }) as Event,
  );
  const query = jest.spyOn(network, 'query').mockResolvedValue({ events, incomplete: false });
  try {
    await expect(
      Promise.all([network.publisherRelays(author), network.publisherRelays(other)]),
    ).resolves.toEqual([['wss://author-0.example/'], ['wss://author-1.example/']]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1]).toEqual([
      { kinds: [10002], authors: [author, other], limit: 2 },
    ]);
  } finally {
    network.destroy();
  }
});

it('shares batched NIP-65 discovery between concurrent outbox query and subscription', async () => {
  jest.useFakeTimers();
  const network = new ApplicationNetwork(author);
  const authors = Array.from({ length: 167 }, (_, i) => i.toString(16).padStart(64, '0'));
  const query = jest.spyOn(network, 'query').mockImplementation(async (_, filters) => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    const events = filters.flatMap((filter) =>
      filter.authors!.map(
        (pubkey) =>
          ({
            pubkey,
            kind: 10002,
            content: '',
            tags: [['r', relay, 'write']],
          }) as Event,
      ),
    );
    return { events, incomplete: false };
  });
  try {
    const start = Date.now();
    const reads = Promise.all([
      network.outboxRoutes(authors, new AbortController().signal),
      network.outboxRoutes(authors, new AbortController().signal),
    ]).then((routes) => ({ routes, elapsed: Date.now() - start }));
    await jest.advanceTimersByTimeAsync(9000);
    const { routes, elapsed } = await reads;
    expect(routes).toEqual([new Map([[relay, authors]]), new Map([[relay, authors]])]);
    expect(elapsed).toBeLessThan(8000);
    expect(query).toHaveBeenCalledTimes(6);
    const filters = query.mock.calls.flatMap(([, filters]) => filters);
    expect(filters.flatMap((filter) => filter.authors)).toEqual(authors);
    expect(
      filters.every(
        (filter) => filter.kinds?.[0] === 10002 && filter.limit === filter.authors?.length,
      ),
    ).toBe(true);
  } finally {
    network.destroy();
    jest.useRealTimers();
  }
});

it('settles a slow outbox query with verified matches while leaving the live subscription open', async () => {
  jest.useFakeTimers();
  const network = new ApplicationNetwork(author);
  const caller = new AbortController();
  const urls = Array.from({ length: 241 }, (_, index) => `wss://relay-${index}.example/`);
  const filters = [{ kinds: [1989], authors: [author], limit: 100 }];
  const event = {
    id: 'post',
    pubkey: author,
    kind: 1989,
    tags: [],
    content: '',
  } as unknown as Event;
  const subscribe = jest.spyOn(network.pool, 'subscribe').mockImplementation((options) => {
    const url = options.relays[0];
    if (options.relays.length === 1) {
      options.abort?.addEventListener('abort', () =>
        options.onEnd?.([{ url, status: 'closed', received: 0 }]),
      );
      if (url === urls[0]) options.onEvent(event, url);
    }
    return () => {};
  });
  try {
    const stop = network.subscribe({
      relays: urls,
      filters,
      abort: caller.signal,
      onEvent: jest.fn(),
    });
    const cutoff = Date.now() + 7800;
    await jest.advanceTimersByTimeAsync(5697);
    const settled = jest.fn();
    const pending = network
      .query(urls, filters, caller.signal, undefined, 8000, undefined, cutoff)
      .then(settled, settled);
    await jest.advanceTimersByTimeAsync(2102);
    expect(settled).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledWith(
      expect.objectContaining({ events: [event], incomplete: true, error: undefined }),
    );
    await pending;
    expect(subscribe.mock.calls[0][0].abort?.aborted).toBe(false);
    expect(caller.signal.aborted).toBe(false);
    stop();
  } finally {
    network.destroy();
    jest.useRealTimers();
  }
});

it('does not open late relay connections when discovery consumed the budget', async () => {
  const network = new ApplicationNetwork(author);
  const query = jest.spyOn(network.pool, 'query');
  try {
    await expect(
      network.query([relay], [{}], undefined, undefined, 8000, undefined, Date.now() - 1),
    ).resolves.toMatchObject({ events: [], incomplete: true, error: 'network-error' });
    expect(query).not.toHaveBeenCalled();
  } finally {
    network.destroy();
  }
});

it('isolates cancellation of 167 outbox authors and drops redundant routes without losing sparse authors', async () => {
  jest.useFakeTimers();
  const network = new ApplicationNetwork(author);
  const authors = Array.from({ length: 167 }, (_, i) => i.toString(16).padStart(64, '0'));
  const slow = new AbortController(),
    live = new AbortController();
  const query = jest.spyOn(network, 'query').mockImplementation(async (_, filters, signal) => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(signal?.aborted).toBe(false);
    const events = filters.flatMap((f) =>
      f.authors!.map(
        (pubkey) =>
          ({
            pubkey,
            kind: 10002,
            content: '',
            tags:
              pubkey === authors[166]
                ? [['r', 'wss://sparse.example/']]
                : [
                    ['r', relay],
                    ['r', 'wss://shared.example/'],
                    ['r', `wss://r-${pubkey.slice(-4)}.example/`],
                  ],
          }) as Event,
      ),
    );
    return { events, incomplete: false };
  });
  try {
    const read = network.outboxRoutes(authors, slow.signal);
    const subscription = network.outboxRoutes(authors, live.signal);
    await jest.advanceTimersByTimeAsync(20);
    const cancelled = expect(read).rejects.toThrow('session-closed');
    slow.abort();
    await cancelled;
    await jest.advanceTimersByTimeAsync(250);
    const routes = await subscription;
    expect([...routes.keys()]).toEqual([relay, 'wss://shared.example/', 'wss://sparse.example/']);
    expect(routes.get(relay)).toEqual(authors.slice(0, 166));
    expect(routes.get('wss://sparse.example/')).toEqual([authors[166]]);
    expect(query).toHaveBeenCalledTimes(6);
  } finally {
    network.destroy();
    jest.useRealTimers();
  }
});

it('uses verified relay lists at the discovery cutoff without caching partial data or stopping live discovery', async () => {
  jest.useFakeTimers();
  const network = new ApplicationNetwork(author);
  const caller = new AbortController(),
    cutoff = new AbortController();
  const other = 'b'.repeat(64);
  const subscriptions: ManagedSubscribeOptions[] = [];
  jest.spyOn(network.pool, 'subscribe').mockImplementation((input) => {
    subscriptions.push(input);
    return () => {};
  });
  try {
    const grouped = network.outboxRoutes([author, other], caller.signal, cutoff.signal);
    const exact = network.routes([author], 'write', false, caller.signal, cutoff.signal);
    const live = network.outboxRoutes([author], caller.signal);
    await jest.advanceTimersByTimeAsync(10);
    expect(subscriptions).toHaveLength(DISCOVERY_RELAYS.length);
    const event = {
      id: 'a'.repeat(64),
      pubkey: author,
      kind: 10002,
      created_at: 2,
      tags: [['r', relay]],
      content: '',
      sig: '',
    } as Event;
    const last = subscriptions.at(-1)!;
    for (const input of subscriptions.slice(0, -1)) {
      input.onEvent(event, input.relays[0]);
      input.onEnd?.([{ url: input.relays[0], status: 'eose', received: 1 }]);
    }
    last.onEvent(
      { ...event, id: 'b'.repeat(64), created_at: 1, tags: [['r', 'wss://older.example/']] },
      last.relays[0],
    );
    cutoff.abort();
    const plan = await grouped;
    expect(plan.get(relay)).toEqual([author]);
    for (const url of DISCOVERY_RELAYS) expect(plan.get(url)).toEqual([other]);
    await expect(exact).resolves.toEqual([relay]);
    expect(last.abort?.aborted).toBe(false);
    const newer = 'wss://newer.example/';
    last.onEvent(
      { ...event, id: 'c'.repeat(64), created_at: 3, tags: [['r', newer]] },
      last.relays[0],
    );
    last.onEnd?.([{ url: last.relays[0], status: 'eose', received: 3 }]);
    await expect(live).resolves.toEqual(new Map([[newer, [author]]]));
    await expect(network.publisherRelays(author)).resolves.toEqual([newer]);
  } finally {
    network.destroy();
    jest.useRealTimers();
  }
});

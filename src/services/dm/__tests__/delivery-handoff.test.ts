import {
  beginRelayTargets,
  deliveryCounts,
  deliveryStatusStore,
  messageDeliveryVerdict,
  relayDeliveryVerdict,
  retryableRelayUrls,
  settleRelayTarget,
  surfacedCopies,
  type MessageDelivery,
} from '../delivery-status';

afterEach(() => {
  deliveryStatusStore.setState({ byId: {} });
});

it.each([
  [1, 1],
  [2, 1],
  [3, 1],
  [4, 2],
  [5, 2],
  [10, 2],
])('with %i targets, requires %i acknowledgements', (total, required) => {
  expect(relayDeliveryVerdict(required - 1, total)).toBe('failed');
  expect(relayDeliveryVerdict(required, total)).toBe('sent');
});

it('never counts an empty relay set as a success', () => {
  expect(relayDeliveryVerdict(0, 0)).toBe('failed');
});

it('keeps failed mirrors retryable after the threshold is met', () => {
  const delivery: MessageDelivery = {
    rumorId: 'rumor',
    phase: 'sent',
    copies: [
      {
        recipient: 'recipient',
        self: false,
        relays: [
          { url: 'wss://one.example/', status: 'ok' },
          { url: 'wss://two.example/', status: 'failed' },
          { url: 'wss://three.example/', status: 'failed', error: 'rejected' },
        ],
      },
    ],
  };

  expect(messageDeliveryVerdict(delivery.copies, false)).toBe('sent');
  expect(deliveryCounts(delivery)).toEqual({ ok: 1, total: 1 });
  expect(retryableRelayUrls(delivery)).toEqual(['wss://two.example/', 'wss://three.example/']);
});

it('suppresses another retry while a target is pending', () => {
  const delivery: MessageDelivery = {
    rumorId: 'rumor',
    phase: 'sent',
    copies: [
      {
        recipient: 'recipient',
        self: false,
        relays: [
          { url: 'wss://one.example/', status: 'ok' },
          { url: 'wss://two.example/', status: 'pending' },
          { url: 'wss://three.example/', status: 'failed' },
        ],
      },
    ],
  };

  expect(messageDeliveryVerdict(delivery.copies, true)).toBe('sent');
  expect(retryableRelayUrls(delivery)).toBeNull();
});

it('includes every frozen copy, including self, in delivery detail', () => {
  const self = { recipient: 'self', self: true, relays: [] };
  const recipient = { recipient: 'peer', self: false, relays: [] };

  expect(surfacedCopies([self, recipient])).toEqual([self, recipient]);
  expect(surfacedCopies([self])).toEqual([self]);
});

it('offers retry for a failed self/sync copy', () => {
  expect(
    retryableRelayUrls({
      rumorId: 'note-to-self',
      phase: 'failed',
      copies: [
        {
          recipient: 'self',
          self: true,
          relays: [{ url: 'wss://self.example/', status: 'failed' }],
        },
      ],
    }),
  ).toEqual(['wss://self.example/']);
});

describe('recipient delivery', () => {
  const delivered = {
    recipient: 'a',
    self: false,
    relays: [{ url: 'wss://ok.example/', status: 'ok' as const }],
  };
  const failed = { recipient: 'b', self: false, relays: [], error: 'missing key' };
  const pending = {
    recipient: 'c',
    self: false,
    relays: [{ url: 'wss://wait.example/', status: 'pending' as const }],
  };
  const sync = { ...pending, recipient: 'self', self: true };

  it('requires each group recipient to meet their own threshold', () => {
    expect(messageDeliveryVerdict([delivered, pending], true)).toBe('queued');
    expect(messageDeliveryVerdict([delivered, failed, sync], true)).toBe('partial');
    expect(messageDeliveryVerdict([delivered, { ...delivered, recipient: 'b' }], false)).toBe(
      'sent',
    );
    expect(messageDeliveryVerdict([failed, { ...failed, recipient: 'a' }], false)).toBe('failed');
    expect(messageDeliveryVerdict([], true)).toBe('queued');
    expect(messageDeliveryVerdict([], false)).toBe('failed');
  });

  it('ignores sync outcomes and keeps the summary consistent with the bubble', () => {
    const copies = [sync, delivered];
    expect(messageDeliveryVerdict(copies, true)).toBe('sent');
    expect(deliveryCounts({ rumorId: 'id', phase: 'sent', copies })).toEqual({ ok: 1, total: 1 });
    expect(messageDeliveryVerdict([failed, sync], true)).toBe('failed');
    expect(messageDeliveryVerdict([failed, { ...sync, relays: delivered.relays }], false)).toBe(
      'failed',
    );
    expect(messageDeliveryVerdict([delivered, { ...failed, self: true }], false)).toBe('sent');
  });

  it('counts self when it is the only recipient', () => {
    expect(messageDeliveryVerdict([sync], true)).toBe('queued');
    expect(messageDeliveryVerdict([{ ...failed, self: true }], false)).toBe('failed');
    const copies = [{ ...sync, relays: delivered.relays }];
    expect(messageDeliveryVerdict(copies, false)).toBe('sent');
    expect(deliveryCounts({ rumorId: 'id', phase: 'sent', copies })).toEqual({ ok: 1, total: 1 });
  });

  it('counts distinct targets and finishes before optional mirrors settle', () => {
    const mirrors = ['a', 'b', 'c'].map((host) => ({
      url: `wss://${host}.example/`,
      status: 'pending' as const,
    }));
    const relays = [
      ...delivered.relays,
      { url: 'https://ok.example', status: 'ok' as const },
      ...mirrors,
    ];
    expect(messageDeliveryVerdict([{ ...delivered, relays }], true)).toBe('queued');
    const accepted = settleRelayTarget(relays, 'wss://second.example/', true);
    expect(messageDeliveryVerdict([{ ...delivered, relays: accepted }], true)).toBe('sent');
  });
});

it('keeps the session store limited to nearby progress', () => {
  deliveryStatusStore.getState().setProximityPhase('rumor', 'awaiting_ack');

  expect(deliveryStatusStore.getState().byId.rumor).toEqual({
    rumorId: 'rumor',
    phase: 'awaiting_ack',
    transport: 'proximity',
    copies: [],
  });
});

it('allows every non-OK state to start while keeping OK terminal', () => {
  expect(
    beginRelayTargets(
      [
        { url: 'wss://ok.example/', status: 'ok' },
        { url: 'wss://failed.example/', status: 'failed', error: 'old' },
      ],
      ['wss://ok.example/', 'wss://failed.example/', 'wss://new.example/'],
    ),
  ).toEqual([
    { url: 'wss://ok.example/', status: 'ok' },
    { url: 'wss://failed.example/', status: 'pending' },
    { url: 'wss://new.example/', status: 'pending' },
  ]);
});

it('settles from the protocol boolean and never regresses OK', () => {
  const accepted = settleRelayTarget(
    [{ url: 'wss://relay.example/', status: 'pending' }],
    'wss://relay.example/',
    true,
  );
  expect(accepted).toEqual([{ url: 'wss://relay.example/', status: 'ok' }]);
  expect(settleRelayTarget(accepted, 'wss://relay.example/', false, 'duplicate')).toEqual(accepted);
});

it('merges legacy delivery aliases and keeps their OK terminal across retries', () => {
  const previous = [
    { url: 'https://RELAY.example//?z=2&a=1#fragment', status: 'ok' as const },
    { url: 'wss://relay.example/?a=1&z=2', status: 'failed' as const },
  ];
  const canonical = [{ url: 'wss://relay.example/?a=1&z=2', status: 'ok' }];
  expect(beginRelayTargets(previous, ['wss://relay.example/?z=2&a=1'])).toEqual(canonical);
  expect(settleRelayTarget(previous, 'wss://relay.example/?z=2&a=1', false, 'duplicate')).toEqual(
    canonical,
  );
  expect(
    retryableRelayUrls({
      rumorId: 'rumor',
      phase: 'sent',
      copies: [{ recipient: 'peer', self: false, relays: previous }],
    }),
  ).toBeNull();
});

import type { Event, EventTemplate } from 'nostr-tools';

import { DISCOVERY_RELAYS } from '@/lib/nostr/relay-url';
import type { PublishEventOpts, RelayPublishResult } from '@/services/relay/relay-pool';

import { reportUser } from '../report.service';

const ACCOUNT = 'a'.repeat(64);
const REPORTED = 'b'.repeat(64);

const mockSignEvent = jest.fn(async (template: EventTemplate): Promise<Event> => ({
  ...template,
  id: 'report-id',
  pubkey: ACCOUNT,
  sig: 'signature',
}));
const mockSigner = { getPublicKey: jest.fn(async () => ACCOUNT), signEvent: mockSignEvent };
const mockPublishEvent = jest.fn<Promise<RelayPublishResult[]>, [PublishEventOpts]>();

jest.mock('@/services/account/account.service', () => ({
  buildSigner: jest.fn(async () => mockSigner),
}));
jest.mock('@/services/relay/relay-pool', () => ({
  relayPool: { publishEvent: (options: PublishEventOpts) => mockPublishEvent(options) },
}));

describe('NIP-56 profile reports', () => {
  beforeEach(() => {
    mockSignEvent.mockClear();
    mockPublishEvent.mockReset().mockImplementation(async ({ relays, onRelay }) => {
      const results: RelayPublishResult[] = relays.map((url, index) => ({
        url,
        outcome: index === 0 ? { ok: true } : { ok: false, reason: 'blocked' },
      }));
      for (const { url, outcome } of results) onRelay?.(url, outcome);
      return results;
    });
  });

  it('signs a kind-1984 report and publishes it to the profile discovery relays', async () => {
    const event = await reportUser({
      accountPubkey: ACCOUNT,
      reportedPubkey: REPORTED,
      type: 'impersonation',
    });

    expect(mockSignEvent).toHaveBeenCalledWith({
      kind: 1984,
      created_at: expect.any(Number),
      tags: [['p', REPORTED, 'impersonation']],
      content: '',
    });
    expect(mockPublishEvent).toHaveBeenCalledWith({
      relays: DISCOVERY_RELAYS,
      event,
      signer: mockSigner,
      onRelay: expect.any(Function),
    });
  });

  it('returns on the first success while the other relays are still pending', async () => {
    mockPublishEvent.mockImplementation(({ relays, onRelay }) => {
      onRelay?.(relays[0], { ok: false, reason: 'blocked' });
      onRelay?.(relays[1], { ok: true });
      return new Promise<RelayPublishResult[]>(() => {});
    });

    await expect(
      reportUser({
        accountPubkey: ACCOUNT,
        reportedPubkey: REPORTED,
        type: 'spam',
      }),
    ).resolves.toMatchObject({ id: 'report-id' });
  });

  it('fails when every relay rejects the report', async () => {
    mockPublishEvent.mockImplementation(async ({ relays }) =>
      relays.map((url) => ({
        url,
        outcome: { ok: false, reason: 'blocked' },
      })),
    );

    await expect(
      reportUser({
        accountPubkey: ACCOUNT,
        reportedPubkey: REPORTED,
        type: 'spam',
        signer: mockSigner,
      }),
    ).rejects.toThrow('No relay accepted the report.');
  });

  it('rejects reporting the active account before signing', async () => {
    await expect(
      reportUser({
        accountPubkey: ACCOUNT,
        reportedPubkey: ACCOUNT,
        type: 'other',
        signer: mockSigner,
      }),
    ).rejects.toThrow('cannot report itself');
    expect(mockSignEvent).not.toHaveBeenCalled();
  });
});

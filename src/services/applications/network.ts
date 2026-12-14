import { assertNotAborted, linkAbort } from '@/platform/abort';
import { platform } from '@/platform';
import { DISCOVERY_RELAYS } from '@/lib/nostr/relay-url';
import {
  matchFilters,
  verifyEvent,
  type Event,
  type EventTemplate,
  type Filter,
} from 'nostr-tools';
import { verifyEventNativeFirst } from '@/services/relay/relay-pool';
import { DEFAULT_EOSE_TIMEOUT_MS } from '@/services/relay/relay-read';
import { buildSigner } from '@/services/account/account-access';
import {
  ManagedRelayPool,
  type ManagedSubscribeOptions,
} from '@/services/relay/managed-relay-pool';
import type { Signer } from '@/services/signer/signer.interface';
import { eventWeight, publicUrl } from '@/services/napplet/protocol';
import { RelayBudget } from '@/services/napplet/relay-budget';
import { metadataFilters } from '@/services/napplet/metadata-batch';
import { groupOutboxAuthors, outboxWriteRelays } from '@/services/napplet/outbox-routing';
export { relayUrls } from './relay-urls';
const METADATA_BATCH_SIZE = 32;
const METADATA_CONCURRENCY = 4;
const livePools = new Set<ManagedRelayPool>();
type MetadataWaiter = {
  resolve(event: Event | null): void;
  reject(error: unknown): void;
  cleanup(): void;
};
type PendingMetadata = {
  key: string;
  pubkey: string;
  kind: number;
  waiters: Set<MetadataWaiter>;
  batch?: MetadataBatch;
};
type MetadataBatch = {
  requests: PendingMetadata[];
  controller: AbortController;
  events: Map<string, Event>;
};
type NetworkRead = {
  events: Event[];
  eventRelays?: Map<string, string[]>;
  incomplete: boolean;
  error?: string;
};
let observing = false;
function observePools() {
  if (observing) return;
  observing = true;
  platform.appState.addChangeListener((state) => {
    for (const pool of livePools) pool.updateAppState(state);
  });
  platform.networkState.addStateListener((state) => {
    for (const pool of livePools) pool.updateNetworkState(state);
  });
  void platform.networkState
    .getState()
    .then((state) => {
      for (const pool of livePools) pool.updateNetworkState(state, true);
    })
    .catch(() => {});
}
/** Each application network owns its connections and AUTH state within one account. */
export class ApplicationNetwork {
  readonly pool = new ManagedRelayPool({
    observeLifecycle: false,
    verifyEvent: (e, relay) => Number.isFinite(eventWeight(e)) && verifyEventNativeFirst(e, relay),
  });
  private signer: Promise<Signer> | undefined;
  private lifetime = new AbortController();
  private metadata = new Map<string, { expires: number; event: Event | null; bytes: number }>();
  private metadataBytes = 0;
  private pendingMetadata = new Map<string, PendingMetadata>();
  private metadataQueue = new Set<PendingMetadata>();
  private metadataTimer?: ReturnType<typeof setTimeout>;
  private destinations = new RelayBudget((relays) => {
    this.pool.forgetIdleRelays(relays);
  });
  constructor(readonly accountPubkey: string) {
    livePools.add(this.pool);
    observePools();
  }
  async getSigner(): Promise<Signer> {
    assertNotAborted(this.lifetime.signal);
    this.signer ??= buildSigner(this.accountPubkey);
    const signer = await this.signer;
    if (this.lifetime.signal.aborted) {
      await signer.destroy?.();
      throw new Error('session-closed');
    }
    return signer;
  }
  async sign(template: EventTemplate): Promise<Event> {
    const signer = await this.getSigner();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    assertNotAborted(this.lifetime.signal);
    const event = await signer.signEvent(template);
    assertNotAborted(this.lifetime.signal);
    if (
      event.pubkey !== this.accountPubkey ||
      event.kind !== template.kind ||
      event.created_at !== template.created_at ||
      event.content !== template.content ||
      JSON.stringify(event.tags) !== JSON.stringify(template.tags) ||
      !verifyEvent(event)
    )
      throw new Error('invalid-signature');
    return event;
  }
  subscribe(
    options: ManagedSubscribeOptions,
    auth?: (event: EventTemplate) => Promise<Event>,
  ): () => void {
    assertNotAborted(this.lifetime.signal);
    assertNotAborted(options.abort);
    const release = this.destinations.retain(options.relays);
    const linked = linkAbort(
      options.abort ? [this.lifetime.signal, options.abort] : [this.lifetime.signal],
    );
    let closed = false,
      close = () => {};
    const finish = () => {
      if (closed) return;
      closed = true;
      linked.signal.removeEventListener('abort', finish);
      try {
        close();
      } finally {
        linked.dispose();
        release();
      }
    };
    linked.signal.addEventListener('abort', finish, { once: true });
    try {
      if (linked.signal.aborted) {
        finish();
        return finish;
      }
      close = this.pool.subscribe({ ...options, abort: linked.signal, signAuth: auth });
      if (closed) close();
      return finish;
    } catch (error) {
      finish();
      throw error;
    }
  }
  query(
    relays: string[],
    filters: Filter[],
    signal?: AbortSignal,
    auth?: (event: EventTemplate) => Promise<Event>,
    timeoutMs = DEFAULT_EOSE_TIMEOUT_MS,
    onEvent?: (event: Event) => void,
    returnBy?: number,
  ): Promise<NetworkRead> {
    assertNotAborted(this.lifetime.signal);
    assertNotAborted(signal);
    if (returnBy !== undefined && returnBy <= Date.now()) {
      return Promise.resolve({ events: [], incomplete: true, error: 'network-error' });
    }
    const signals = signal ? [this.lifetime.signal, signal] : [this.lifetime.signal];
    const cutoff = returnBy !== undefined ? new AbortController() : undefined;
    if (cutoff) signals.push(cutoff.signal);
    const linked = linkAbort(signals);
    let release: (() => void) | undefined;
    try {
      release = this.destinations.retain(relays);
      // Closing just this pool read settles outstanding relays with their partial results.
      const timer =
        cutoff && returnBy !== undefined
          ? setTimeout(() => cutoff.abort(), Math.max(0, returnBy - Date.now()))
          : undefined;
      return this.readQuery(relays, filters, linked.signal, auth, timeoutMs, onEvent)
        .then((result) => {
          assertNotAborted(this.lifetime.signal);
          assertNotAborted(signal);
          return result;
        })
        .finally(() => {
          clearTimeout(timer);
          linked.dispose();
          release?.();
        });
    } catch (error) {
      linked.dispose();
      release?.();
      throw error;
    }
  }
  private async readQuery(
    relays: string[],
    filters: Filter[],
    abort: AbortSignal,
    auth: ((event: EventTemplate) => Promise<Event>) | undefined,
    timeoutMs: number,
    onEvent?: (event: Event) => void,
  ): Promise<NetworkRead> {
    const events = new Map<string, Event>();
    const eventRelays = new Map<string, string[]>();
    const result = await this.pool.query({
      relays,
      filters,
      abort,
      signAuth: auth,
      timeoutMs,
      onEventSource: (event, relayUrl) => {
        if (events.has(event.id)) eventRelays.set(event.id, [relayUrl]);
      },
      onEvent: (event) => {
        if (events.has(event.id) || !matchFilters(filters, event)) return;
        events.set(event.id, event);
        onEvent?.(event);
      },
    });
    return {
      events: [...events.values()],
      eventRelays,
      // Strict consumers still need to distinguish wire EOSE from a deadline or rejection.
      incomplete:
        !result.relays.length ||
        result.relays.some((relay) => relay.status !== 'eose' || relay.reason !== undefined),
      error: !events.size && result.status === 'failed' ? 'network-error' : undefined,
    };
  }
  async replaceable(
    pubkey: string,
    kind: number,
    signal?: AbortSignal,
    cutoff?: AbortSignal,
  ): Promise<Event | null> {
    assertNotAborted(signal);
    assertNotAborted(this.lifetime.signal);
    const key = `${pubkey}:${kind}`,
      cached = this.metadata.get(key);
    if (cached && cached.expires > Date.now()) return cached.event;
    let request = this.pendingMetadata.get(key);
    if (cutoff?.aborted) return request?.batch?.events.get(key) ?? null;
    if (!request || request.batch?.controller.signal.aborted) {
      request = { key, pubkey, kind, waiters: new Set() };
      this.pendingMetadata.set(key, request);
      this.metadataQueue.add(request);
      this.metadataTimer ??= setTimeout(() => {
        this.metadataTimer = undefined;
        void this.flushMetadata();
      }, 8);
    }
    const pending = request;
    return new Promise((resolve, reject) => {
      const signals = signal ? [this.lifetime.signal, signal] : [this.lifetime.signal];
      if (cutoff) signals.push(cutoff);
      const linked = linkAbort(signals);
      const cancel = () => {
        pending.waiters.delete(waiter);
        waiter.cleanup();
        const batch = pending.batch;
        // A discovery cutoff snapshots this waiter's verified data without finalizing the batch.
        if (cutoff?.aborted && !signal?.aborted && !this.lifetime.signal.aborted)
          resolve(batch?.events.get(key) ?? null);
        else reject(new Error('session-closed'));
        if (batch && batch.requests.every((request) => !request.waiters.size))
          batch.controller.abort();
        if (!batch && !pending.waiters.size) {
          this.metadataQueue.delete(pending);
          if (this.pendingMetadata.get(key) === pending) this.pendingMetadata.delete(key);
        }
      };
      const waiter: MetadataWaiter = {
        resolve,
        reject,
        cleanup: () => {
          linked.signal.removeEventListener('abort', cancel);
          linked.dispose();
        },
      };
      pending.waiters.add(waiter);
      linked.signal.addEventListener('abort', cancel, { once: true });
      if (linked.signal.aborted) cancel();
    });
  }
  private async flushMetadata() {
    const queued = [...this.metadataQueue];
    this.metadataQueue.clear();
    const requests = queued.filter((request) => request.waiters.size);
    const jobs: PendingMetadata[][] = [];
    for (let offset = 0; offset < requests.length; offset += METADATA_BATCH_SIZE) {
      jobs.push(requests.slice(offset, offset + METADATA_BATCH_SIZE));
    }
    await Promise.all(
      Array.from({ length: Math.min(jobs.length, METADATA_CONCURRENCY) }, async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) await this.fetchMetadataBatch(job);
      }),
    );
  }
  private async fetchMetadataBatch(requests: PendingMetadata[]) {
    requests = requests.filter((request) => request.waiters.size);
    if (!requests.length) return;
    const events = new Map<string, Event>(),
      completed = new Set<string>(),
      failures = new Map<string, unknown>();
    const batch: MetadataBatch = { requests, controller: new AbortController(), events };
    for (const request of requests) request.batch = batch;
    const remember = (event: Event) => {
      const key = `${event.pubkey}:${event.kind}`,
        previous = events.get(key);
      if (
        !previous ||
        event.created_at > previous.created_at ||
        (event.created_at === previous.created_at && event.id < previous.id)
      )
        events.set(key, event);
    };
    const relays = DISCOVERY_RELAYS;
    try {
      for (const filters of metadataFilters(requests)) {
        const affected = requests.filter((request) =>
          filters.some(
            (filter) =>
              filter.kinds!.includes(request.kind) && filter.authors!.includes(request.pubkey),
          ),
        );
        try {
          const result = await this.query(
            relays,
            filters,
            batch.controller.signal,
            undefined,
            undefined,
            remember,
          );
          for (const event of result.events) remember(event);
          for (const request of affected) {
            if (!result.incomplete && !result.error) completed.add(request.key);
            else failures.set(request.key, new Error(result.error ?? 'network-error'));
          }
        } catch (error) {
          for (const request of affected) failures.set(request.key, error);
        }
      }
    } finally {
      for (const request of requests) {
        if (this.pendingMetadata.get(request.key) === request)
          this.pendingMetadata.delete(request.key);
        const event = events.get(request.key) ?? null,
          error = failures.get(request.key);
        if (request.waiters.size && completed.has(request.key) && !this.lifetime.signal.aborted)
          this.cacheMetadata(request.key, event);
        for (const waiter of request.waiters) {
          waiter.cleanup();
          if (error && !event) waiter.reject(error);
          else waiter.resolve(event);
        }
        request.waiters.clear();
      }
    }
  }
  private cacheMetadata(key: string, event: Event | null) {
    const bytes = event ? eventWeight(event) : 128,
      prior = this.metadata.get(key);
    if (prior) {
      this.metadataBytes -= prior.bytes;
      this.metadata.delete(key);
    }
    while (this.metadata.size >= 256 || this.metadataBytes + bytes > 4 * 1024 * 1024) {
      const oldest = this.metadata.keys().next().value;
      if (!oldest) break;
      this.metadataBytes -= this.metadata.get(oldest)!.bytes;
      this.metadata.delete(oldest);
    }
    this.metadata.set(key, { event, bytes, expires: Date.now() + 60000 });
    this.metadataBytes += bytes;
  }
  async mediaServers(pubkey: string, signal?: AbortSignal): Promise<string[]> {
    const event = await this.replaceable(pubkey, 10063, signal);
    const servers = new Set<string>();
    for (const tag of event?.tags ?? []) {
      if (tag[0] !== 'server') continue;
      try {
        servers.add(publicUrl(tag[1]));
      } catch {
        /* Ignore unusable public server hints. */
      }
      if (servers.size === 8) break;
    }
    return [...servers];
  }
  async publisherRelays(pubkey: string): Promise<string[]> {
    if (!/^[a-f0-9]{64}$/.test(pubkey)) throw new Error('invalid-author');
    const event = await this.replaceable(pubkey, 10002);
    return [
      ...new Set(
        event?.tags
          .filter((tag) => tag[0] === 'r' && (!tag[2] || tag[2] === 'write'))
          .flatMap((tag) => {
            try {
              return [publicUrl(tag[1], true)];
            } catch {
              return [];
            }
          }) ?? [],
      ),
    ];
  }
  async outboxRoutes(
    authors: string[],
    signal: AbortSignal,
    cutoff?: AbortSignal,
  ): Promise<Map<string, string[]>> {
    const lists = new Map<string, string[]>();
    const width = METADATA_BATCH_SIZE * METADATA_CONCURRENCY;
    for (let offset = 0; offset < authors.length; offset += width) {
      assertNotAborted(signal);
      assertNotAborted(this.lifetime.signal);
      const batch = authors.slice(offset, offset + width);
      const events = await Promise.all(
        batch.map((author) =>
          this.replaceable(author, 10002, signal, cutoff).catch(() => {
            assertNotAborted(signal);
            assertNotAborted(this.lifetime.signal);
            return null;
          }),
        ),
      );
      for (let index = 0; index < batch.length; index++)
        lists.set(batch[index], outboxWriteRelays(events[index]));
      if (!cutoff?.aborted && offset + width < authors.length)
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    assertNotAborted(signal);
    assertNotAborted(this.lifetime.signal);
    return groupOutboxAuthors(lists);
  }
  async routes(
    pubkeys: string[],
    direction: 'read' | 'write',
    required = false,
    signal?: AbortSignal,
    cutoff?: AbortSignal,
  ): Promise<string[]> {
    if (pubkeys.some((p) => !/^[a-f0-9]{64}$/.test(p))) throw new Error('invalid-authors');
    const urls = new Set<string>();
    // Fill one wave of metadata queries for outbox reads. Keep required recipient lookups fail-fast.
    const width =
      direction === 'write' && !required ? METADATA_BATCH_SIZE * METADATA_CONCURRENCY : 4;
    for (let offset = 0; offset < pubkeys.length; offset += width) {
      await Promise.all(
        pubkeys.slice(offset, offset + width).map(async (pubkey) => {
          const event = await this.replaceable(pubkey, 10002, signal, cutoff).catch(() => {
            assertNotAborted(signal);
            assertNotAborted(this.lifetime.signal);
            return null;
          });
          const candidates =
            event?.tags
              .filter((t) => t[0] === 'r' && (!t[2] || t[2] === direction))
              .flatMap((t) => {
                try {
                  return [publicUrl(t[1], true)];
                } catch {
                  return [];
                }
              }) ?? [];
          if (required && !candidates.length) throw new Error('recipient-relays-unavailable');
          for (const url of candidates.length ? candidates : DISCOVERY_RELAYS) urls.add(url);
        }),
      );
    }
    return urls.size ? [...urls] : required ? [] : DISCOVERY_RELAYS;
  }
  async publish(
    event: Event,
    relays: string[],
    auth?: (template: EventTemplate) => Promise<Event>,
  ) {
    assertNotAborted(this.lifetime.signal);
    const deadline = Date.now() + 8000;
    const release = this.destinations.retain(relays);
    try {
      assertNotAborted(this.lifetime.signal);
      const results = await Promise.all(
        relays.map(
          async (url) =>
            [
              url,
              (
                await this.pool.publishToRelay({
                  url,
                  event,
                  signAuth: auth,
                  timeoutMs: Math.max(1, deadline - Date.now()),
                  abort: this.lifetime.signal,
                })
              ).ok,
            ] as const,
        ),
      );
      assertNotAborted(this.lifetime.signal);
      return Object.fromEntries(results);
    } finally {
      release();
    }
  }
  destroy(): void {
    livePools.delete(this.pool);
    this.lifetime.abort();
    this.destinations.close();
    clearTimeout(this.metadataTimer);
    this.metadataQueue.clear();
    this.pendingMetadata.clear();
    this.pool.destroy();
    this.metadata.clear();
    void this.signer?.then((s) => s.destroy?.()).catch(() => {});
  }
}

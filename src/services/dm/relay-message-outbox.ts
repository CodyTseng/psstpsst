import { and, asc, eq, exists, gt, isNull, lte, ne, notExists, or } from 'drizzle-orm';
import type { Event, EventTemplate } from 'nostr-tools';

import { db } from '@/db/client';
import {
  messageDeliveryCopies,
  messageDeletions,
  messages,
  relayOutboxJobs,
  relayOutboxJobTargets,
  relayOutboxPayloads,
} from '@/db/schema';
import type { DeliveryRelayRecord } from '@/db/schema/message-delivery-copies';
import type { Rumor } from '@/db/schema/types';
import { reactionRetractionTarget } from '@/lib/nostr/reaction-retraction';
import { normalizeRelayUrl } from '@/lib/nostr/relay-url';
import { getPTags } from '@/lib/nostr/tags';
import { platform } from '@/platform';

import { buildSigner } from '../account/account.service';
import {
  createGiftWrappedMessage,
  KIND_CHAT,
  KIND_FILE,
  KIND_REACTION,
  type SignSeal,
} from '../crypto/nip17-gift-wrap';
import {
  MAX_RELAY_RETRY_TIMER_MS,
  RELAY_RATE_LIMIT_BACKOFF_MS,
  relayRetryDeadline,
} from '../relay/publish-retry';
import { relayPool, type PublishOutcome } from '../relay/relay-pool';
import { capDeliveryRelays } from '../relay/relay-router';
import type { Signer } from '../signer/signer.interface';
import {
  beginRelayTargets,
  deliveryCopyVerdict,
  messageDeliveryVerdict,
  normalizeRelayDeliveries,
  settleRelayTarget,
} from './delivery-status';
import type { EncryptionKeypair } from './encryption-key.service';
import { isSelfAddressedMessageDeletion, withoutDeletionSource } from './message-deletions';
import { resolvePeerMessagingMetadata } from './peer-encryption-key.service';
import { persistProcessedGiftWrap } from './sync-store';

const PUBLISH_TIMEOUT_MS = 10_000;
const RECIPIENT_PREPARATION_CONCURRENCY = 4;
const MAX_RATE_LIMIT_RETRIES = 3;

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

type RelayOutboxSession = {
  accountPubkey: string;
  encryptionKeypair: EncryptionKeypair;
  dmRelays: string[];
  signSeal: SignSeal;
};

const DELETION_RETRY_MS = 60_000;

function canPublishMessage() {
  return and(
    or(ne(messages.kind, KIND_REACTION), eq(messages.deleted, false)),
    or(
      isNull(messages.disappearAfterSeconds),
      and(
        eq(messages.deleted, false),
        or(isNull(messages.expiresAt), gt(messages.expiresAt, Date.now())),
      ),
    ),
  );
}

type RelayJob = typeof relayOutboxJobs.$inferSelect;
type RelayTarget = typeof relayOutboxJobTargets.$inferSelect;

function isDurableDelivery(kind: number): boolean {
  return kind === KIND_CHAT || kind === KIND_FILE;
}

function normalizeTargets(urls: string[]): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const url of urls) {
    try {
      const value = normalizeRelayUrl(url);
      if (!seen.has(value)) {
        seen.add(value);
        normalized.push(value);
      }
    } catch {
      // Invalid relay metadata cannot become a queue target.
    }
  }
  return normalized;
}

function pendingRelays(
  previous: DeliveryRelayRecord[] | undefined,
  targetUrls: string[],
): DeliveryRelayRecord[] {
  return beginRelayTargets(previous ?? [], targetUrls);
}

// Removing pending targets would lower the threshold without a new acknowledgement.
function failPendingRelays(
  relays: DeliveryRelayRecord[],
  urls: ReadonlySet<string>,
): DeliveryRelayRecord[] {
  return relays.map((relay) =>
    relay.status === 'pending' && urls.has(normalizeRelayUrl(relay.url))
      ? { ...relay, status: 'failed' }
      : relay,
  );
}

function messageError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function mapBounded<T, R>(
  values: readonly T[],
  concurrency: number,
  work: (value: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < values.length) {
      const index = next++;
      results[index] = await work(values[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()));
  return results;
}

/**
 * Durable, account-scoped FIFO relay delivery. The database is both the queue
 * and the crash-recovery boundary; this class only owns the active worker.
 */
class RelayMessageOutbox {
  private session: RelayOutboxSession | null = null;
  private generation = 0;
  private drainTask: Promise<void> | null = null;
  private wakeRequested = false;
  private online = true;
  private observing = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private currentPublishAbort: AbortController | null = null;
  private readonly messageWrites = new Map<string, Promise<void>>();

  isSending(accountPubkey: string): boolean {
    return this.session?.accountPubkey === accountPubkey && this.drainTask !== null;
  }

  private startObserving(): void {
    if (this.observing) return;
    this.observing = true;
    const networkState = platform.networkState;
    if (!networkState) return;
    networkState.addStateListener((state) => {
      this.online = state.isConnected !== false;
      if (!this.online) {
        this.clearRetryTimer();
        this.currentPublishAbort?.abort();
      } else this.wake();
    });
    void networkState
      .getState()
      .then((state) => {
        this.online = state.isConnected !== false;
        if (this.online) this.wake();
      })
      .catch(() => {});
  }

  activate(session: RelayOutboxSession): void {
    this.startObserving();
    this.deactivate();
    this.session = session;
    this.generation += 1;
    this.wake();
  }

  deactivate(): void {
    this.generation += 1;
    this.clearRetryTimer();
    this.currentPublishAbort?.abort();
    this.currentPublishAbort = null;
    this.session = null;
  }

  /** Account removal waits for already-started preparation and DB writes after
   * invalidating the session, so stale work cannot recreate deleted rows. */
  async waitForIdle(): Promise<void> {
    while (this.drainTask || this.messageWrites.size > 0) {
      await Promise.allSettled([
        ...(this.drainTask ? [this.drainTask] : []),
        ...this.messageWrites.values(),
      ]);
    }
  }

  wake(accountPubkey?: string): void {
    if (accountPubkey && this.session?.accountPubkey !== accountPubkey) return;
    // Some focused service tests replace the database module with an empty
    // boundary mock. Production adapters always expose the async query API.
    if (typeof (db as unknown as { select?: unknown }).select !== 'function') return;
    this.clearRetryTimer();
    this.wakeRequested = true;
    if (this.drainTask) return;
    this.drainTask = this.drain()
      .catch((error) => {
        console.warn('[relay-outbox] Worker stopped after an unexpected error.', error);
      })
      .finally(() => {
        this.drainTask = null;
        if (this.wakeRequested) this.wake();
      });
  }

  async enqueueRetryAll(accountPubkey: string, messageId: string): Promise<void> {
    await this.enqueueAll(accountPubkey, messageId, 'all_recipient_relays');
  }

  /** Republish the immutable rumor, including previously acknowledged targets. */
  async enqueueResend(accountPubkey: string, messageId: string): Promise<void> {
    await this.enqueueAll(accountPubkey, messageId, 'resend_all');
  }

  private async enqueueAll(
    accountPubkey: string,
    messageId: string,
    scope: 'all_recipient_relays' | 'resend_all',
  ): Promise<void> {
    await db.transaction(async (tx) => {
      const message = await tx
        .select({ deliveryStatus: messages.deliveryStatus, rumor: messages.rumor })
        .from(messages)
        .where(
          and(
            eq(messages.accountPubkey, accountPubkey),
            eq(messages.id, messageId),
            canPublishMessage(),
          ),
        )
        .get();
      if (!message) throw new Error('Message not found');
      if (message.rumor.pubkey !== accountPubkey) {
        throw new Error("Cannot resend another author's message");
      }
      const pending = await tx
        .select({ id: relayOutboxJobs.id })
        .from(relayOutboxJobs)
        .where(
          and(
            eq(relayOutboxJobs.accountPubkey, accountPubkey),
            eq(relayOutboxJobs.messageId, messageId),
            eq(relayOutboxJobs.scope, scope),
          ),
        )
        .limit(1)
        .get();
      if (pending) return;
      await tx.insert(relayOutboxJobs).values({
        accountPubkey,
        messageId,
        scope,
        createdAt: nowSeconds(),
      });
      if (message.deliveryStatus !== 'sent') {
        await tx
          .update(messages)
          .set({ deliveryStatus: 'queued', deliveryError: null })
          .where(and(eq(messages.accountPubkey, accountPubkey), eq(messages.id, messageId)));
      }
    });
    this.wake(accountPubkey);
  }

  async enqueueRetryTargets(
    accountPubkey: string,
    messageId: string,
    recipientPubkey: string,
    relayUrls: string[],
  ): Promise<void> {
    const requested = new Set(normalizeTargets(relayUrls));
    await db.transaction(async (tx) => {
      const copy = await tx
        .select()
        .from(messageDeliveryCopies)
        .where(
          and(
            eq(messageDeliveryCopies.accountPubkey, accountPubkey),
            eq(messageDeliveryCopies.messageId, messageId),
            eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
          ),
        )
        .get();
      if (!copy) throw new Error('Delivery copy not found');
      const targets = normalizeRelayDeliveries(copy.relays)
        .filter((relay) => relay.status === 'failed' && requested.has(relay.url))
        .map((relay) => ({ recipientPubkey, relayUrl: relay.url }));
      if (targets.length === 0 && !copy.error) return;

      const [job] = await tx
        .insert(relayOutboxJobs)
        .values({
          accountPubkey,
          messageId,
          scope: 'selected_copy',
          recipientPubkey,
          createdAt: nowSeconds(),
        })
        .returning({ id: relayOutboxJobs.id })
        .all();
      if (!job) throw new Error('Failed to create relay retry job');
      if (targets.length > 0) {
        await tx
          .insert(relayOutboxJobTargets)
          .values(targets.map((target) => ({ jobId: job.id, ...target })))
          .onConflictDoNothing();
      }

      const message = await tx
        .select({ deliveryStatus: messages.deliveryStatus, tags: messages.tags })
        .from(messages)
        .where(and(eq(messages.accountPubkey, accountPubkey), eq(messages.id, messageId)))
        .get();
      if (!message || message.deliveryStatus === 'sent') return;
      if (
        recipientPubkey === accountPubkey &&
        getPTags(message.tags).some((key) => key !== accountPubkey)
      )
        return;
      if (
        deliveryCopyVerdict({ relays: copy.relays, error: copy.error ?? undefined }) !== 'delivered'
      ) {
        await tx
          .update(messages)
          .set({ deliveryStatus: 'queued', deliveryError: null })
          .where(and(eq(messages.accountPubkey, accountPubkey), eq(messages.id, messageId)));
      }
    });
    this.wake(accountPubkey);
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private async drain(): Promise<void> {
    this.wakeRequested = false;
    const session = this.session;
    const generation = this.generation;
    if (!session || !this.online || platform.appState.currentState() !== 'active') return;

    while (
      this.session === session &&
      this.generation === generation &&
      this.online &&
      platform.appState.currentState() === 'active'
    ) {
      const matchingJob = eq(relayOutboxJobTargets.jobId, relayOutboxJobs.id);
      const targets = db.select({ jobId: relayOutboxJobTargets.jobId }).from(relayOutboxJobTargets);
      const job = await db
        .select()
        .from(relayOutboxJobs)
        .where(
          and(
            eq(relayOutboxJobs.accountPubkey, session.accountPubkey),
            lte(relayOutboxJobs.nextAttemptAt, Date.now()),
            or(
              notExists(targets.where(matchingJob)),
              exists(
                db
                  .select({ jobId: relayOutboxJobTargets.jobId })
                  .from(relayOutboxJobTargets)
                  .where(and(matchingJob, lte(relayOutboxJobTargets.nextAttemptAt, Date.now()))),
              ),
            ),
          ),
        )
        .orderBy(asc(relayOutboxJobs.id))
        .limit(1)
        .get();
      if (!job) {
        const now = Date.now();
        const [nextTarget, nextJob] = await Promise.all([
          db
            .select({ at: relayOutboxJobTargets.nextAttemptAt })
            .from(relayOutboxJobTargets)
            .innerJoin(relayOutboxJobs, matchingJob)
            .where(
              and(
                eq(relayOutboxJobs.accountPubkey, session.accountPubkey),
                lte(relayOutboxJobs.nextAttemptAt, now),
              ),
            )
            .orderBy(asc(relayOutboxJobTargets.nextAttemptAt))
            .limit(1)
            .get(),
          db
            .select({ at: relayOutboxJobs.nextAttemptAt })
            .from(relayOutboxJobs)
            .where(
              and(
                eq(relayOutboxJobs.accountPubkey, session.accountPubkey),
                gt(relayOutboxJobs.nextAttemptAt, now),
              ),
            )
            .orderBy(asc(relayOutboxJobs.nextAttemptAt))
            .limit(1)
            .get(),
        ]);
        const next = Math.min(nextTarget?.at ?? Infinity, nextJob?.at ?? Infinity);
        if (Number.isFinite(next) && this.isCurrent(session, generation) && this.online) {
          this.retryTimer = setTimeout(
            () => this.wake(session.accountPubkey),
            Math.min(MAX_RELAY_RETRY_TIMER_MS, Math.max(0, next - Date.now())),
          );
        }
        return;
      }
      try {
        const completed = await this.processJob(job, session, generation);
        if (!completed) return;
      } catch (error) {
        console.warn('[relay-outbox] Worker paused after an unexpected error.', error);
        return;
      }
    }
  }

  private isCurrent(session: RelayOutboxSession, generation: number): boolean {
    return this.session === session && this.generation === generation;
  }

  private async processJob(
    job: RelayJob,
    session: RelayOutboxSession,
    generation: number,
  ): Promise<boolean> {
    const message = await db
      .select({ rumor: messages.rumor, expiresAt: messages.expiresAt })
      .from(messages)
      .where(
        and(
          eq(messages.accountPubkey, job.accountPubkey),
          eq(messages.id, job.messageId),
          canPublishMessage(),
        ),
      )
      .get();
    const jobRumor =
      message ??
      (await db
        .select({ rumor: messageDeletions.rumor })
        .from(messageDeletions)
        .where(
          and(
            eq(messageDeletions.accountPubkey, job.accountPubkey),
            eq(messageDeletions.id, job.messageId),
          ),
        )
        .get());
    if (!jobRumor) {
      await db.delete(relayOutboxJobs).where(eq(relayOutboxJobs.id, job.id));
      return true;
    }

    const rumor = message ? message.rumor : withoutDeletionSource(jobRumor.rumor);
    // Scrubbing keeps the target duration, so a resumed job can still pick its retry policy.
    const targetId = isSelfAddressedMessageDeletion(rumor, job.accountPubkey)
      ? rumor.tags.find(([key]) => key === 'e')?.[1]
      : undefined;
    const target = targetId
      ? await db
          .select({ duration: messages.disappearAfterSeconds })
          .from(messages)
          .where(and(eq(messages.accountPubkey, job.accountPubkey), eq(messages.id, targetId)))
          .get()
      : undefined;
    const retryDeletion = !!reactionRetractionTarget(rumor) || target?.duration != null;
    const durable = isDurableDelivery(rumor.kind);
    let targets = await this.loadTargets(job.id);
    if (
      targets.length === 0 &&
      (job.scope === 'all_recipient_relays' ||
        job.scope === 'selected_copy' ||
        job.scope === 'resend_all')
    ) {
      try {
        targets = await this.prepareAllTargets(job, rumor, durable, session, generation);
      } catch (error) {
        if (!this.isCurrent(session, generation) || !this.online) return false;
        if (retryDeletion) await this.deferDeletion(job);
        else await this.failBeforePublish(job, durable, messageError(error));
        return true;
      }
    }
    if (targets.length === 0) {
      if (retryDeletion) await this.deferDeletion(job);
      else await this.finishEmptyJob(job, durable);
      return true;
    }

    if (!this.isCurrent(session, generation) || !this.online) return false;
    targets = targets.filter((target) => target.nextAttemptAt <= Date.now());
    targets = await this.skipSuccessfulTargets(job, targets, durable);
    if (targets.length === 0) return true;

    try {
      await this.ensurePayloads(job, rumor, targets, session, generation, retryDeletion);
    } catch (error) {
      if (!this.isCurrent(session, generation) || !this.online) return false;
      if (retryDeletion) await this.deferDeletion(job);
      else await this.failBeforePublish(job, durable, messageError(error), true);
      return true;
    }
    if (!this.isCurrent(session, generation) || !this.online) return false;
    targets = await this.loadTargets(job.id);
    if (targets.length === 0) {
      await this.finishEmptyJob(job, durable);
      return true;
    }
    targets = targets.filter((target) => target.nextAttemptAt <= Date.now());
    if (targets.length === 0) return true;
    if (durable) await this.markTargetsPending(job, targets);

    const payloadRows = await db
      .select()
      .from(relayOutboxPayloads)
      .where(eq(relayOutboxPayloads.jobId, job.id))
      .all();
    if (rumor.kind === KIND_REACTION) {
      const current = await db
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.accountPubkey, job.accountPubkey),
            eq(messages.id, job.messageId),
            eq(messages.deleted, false),
          ),
        )
        .get();
      if (!current) {
        await db.delete(relayOutboxJobs).where(eq(relayOutboxJobs.id, job.id));
        return true;
      }
      if (!this.isCurrent(session, generation) || !this.online) return false;
    }
    if (message?.expiresAt != null && message.expiresAt <= Date.now()) {
      await db.delete(relayOutboxJobs).where(eq(relayOutboxJobs.id, job.id));
      return true;
    }
    const payloadByRecipient = new Map(
      payloadRows.map((row) => [row.recipientPubkey, row.giftWrap] as const),
    );
    const byRecipient = new Map<string, RelayTarget[]>();
    for (const target of targets) {
      const entries = byRecipient.get(target.recipientPubkey) ?? [];
      entries.push(target);
      byRecipient.set(target.recipientPubkey, entries);
    }

    // Conversation deletion removes the durable job while this worker may be
    // yielding for signing or I/O. Only live jobs may enter publication.
    const queued = await db
      .select({ id: relayOutboxJobs.id })
      .from(relayOutboxJobs)
      .where(eq(relayOutboxJobs.id, job.id))
      .get();
    if (!queued) return true;
    if (!this.isCurrent(session, generation) || !this.online) return false;

    const abort = new AbortController();
    this.currentPublishAbort = abort;
    let signerPromise: Promise<Signer> | null = null;
    const signAuth = (template: EventTemplate): Promise<Event> => {
      signerPromise ??= buildSigner(job.accountPubkey);
      return signerPromise.then((signer) => signer.signEvent(template));
    };
    try {
      const writes: Promise<void>[] = [];
      await Promise.all(
        Array.from(byRecipient.entries()).map(async ([recipientPubkey, recipientTargets]) => {
          const giftWrap = payloadByRecipient.get(recipientPubkey);
          if (!giftWrap) throw new Error('Relay outbox payload is missing');
          const storedUrls = new Map<string, string[]>();
          for (const target of recipientTargets) {
            try {
              const normalized = normalizeRelayUrl(target.relayUrl);
              const urls = storedUrls.get(normalized) ?? [];
              urls.push(target.relayUrl);
              storedUrls.set(normalized, urls);
            } catch (error) {
              writes.push(
                this.settleTarget(
                  job,
                  recipientPubkey,
                  target.relayUrl,
                  { ok: false, reason: messageError(error) },
                  durable,
                ),
              );
            }
          }
          if (storedUrls.size === 0) return;
          await relayPool.publishEvent({
            relays: Array.from(storedUrls.keys()),
            event: giftWrap,
            expiresAt: message?.expiresAt ?? undefined,
            signAuth,
            timeoutMs: PUBLISH_TIMEOUT_MS,
            abort: abort.signal,
            onRelay: (url, outcome) => {
              if (!abort.signal.aborted && this.isCurrent(session, generation)) {
                for (const storedUrl of storedUrls.get(url) ?? [url]) {
                  writes.push(
                    this.settleTarget(
                      job,
                      recipientPubkey,
                      storedUrl,
                      outcome,
                      durable,
                      retryDeletion,
                    ),
                  );
                }
              }
            },
          });
        }),
      );
      await Promise.all(writes);
      return !abort.signal.aborted;
    } finally {
      if (this.currentPublishAbort === abort) this.currentPublishAbort = null;
    }
  }

  private async deferDeletion(job: RelayJob): Promise<void> {
    await db
      .update(relayOutboxJobs)
      .set({ nextAttemptAt: Date.now() + DELETION_RETRY_MS })
      .where(eq(relayOutboxJobs.id, job.id));
  }

  private loadTargets(jobId: number): Promise<RelayTarget[]> {
    return db
      .select()
      .from(relayOutboxJobTargets)
      .where(eq(relayOutboxJobTargets.jobId, jobId))
      .all();
  }

  private async prepareAllTargets(
    job: RelayJob,
    rumor: Rumor,
    durable: boolean,
    session: RelayOutboxSession,
    generation: number,
  ): Promise<RelayTarget[]> {
    const frozenParticipants = Array.from(
      new Set([...getPTags(rumor.tags), job.accountPubkey]),
    ).sort();
    const participants =
      job.scope === 'selected_copy'
        ? frozenParticipants.filter((participant) => participant === job.recipientPubkey)
        : frozenParticipants;
    if (participants.length === 0) throw new Error('Message has no recipients');

    const outcomes = await mapBounded(
      participants,
      RECIPIENT_PREPARATION_CONCURRENCY,
      async (
        participant,
      ): Promise<{
        recipientPubkey: string;
        relays: string[];
        error: string | null;
      }> => {
        try {
          if (participant === job.accountPubkey) {
            const relays = normalizeTargets(capDeliveryRelays(session.dmRelays));
            if (relays.length === 0) throw new Error('Account has no DM relays');
            return { recipientPubkey: participant, relays, error: null };
          }
          const metadata = await resolvePeerMessagingMetadata({
            peerPubkey: participant,
            searchRelays: session.dmRelays,
          });
          const encryptionKey = metadata.encryptionPubkey;
          if (!encryptionKey) {
            throw new Error(`Recipient ${participant.slice(0, 8)}… has no known encryption key`);
          }
          const relays = normalizeTargets(capDeliveryRelays(metadata.dmRelays));
          if (relays.length === 0) {
            throw new Error(`Recipient ${participant.slice(0, 8)}… has no published DM relays`);
          }
          return { recipientPubkey: participant, relays, error: null };
        } catch (error) {
          return { recipientPubkey: participant, relays: [], error: messageError(error) };
        }
      },
    );
    if (!this.isCurrent(session, generation) || !this.online) {
      throw new Error('Relay outbox session changed');
    }

    const now = nowSeconds();
    await db.transaction(async (tx) => {
      const pending = await tx
        .select({ id: relayOutboxJobs.id })
        .from(relayOutboxJobs)
        .where(eq(relayOutboxJobs.id, job.id))
        .get();
      if (!pending) return;

      for (const outcome of outcomes) {
        const { recipientPubkey, relays, error } = outcome;
        if (relays.length > 0) {
          await tx
            .insert(relayOutboxJobTargets)
            .values(relays.map((relayUrl) => ({ jobId: job.id, recipientPubkey, relayUrl })))
            .onConflictDoNothing();
        }
        if (!durable) continue;
        const existing = await tx
          .select({ relays: messageDeliveryCopies.relays })
          .from(messageDeliveryCopies)
          .where(
            and(
              eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
              eq(messageDeliveryCopies.messageId, job.messageId),
              eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
            ),
          )
          .get();
        const nextRelays =
          relays.length > 0 ? pendingRelays(existing?.relays, relays) : (existing?.relays ?? []);
        await tx
          .insert(messageDeliveryCopies)
          .values({
            accountPubkey: job.accountPubkey,
            messageId: job.messageId,
            recipientPubkey,
            relays: nextRelays,
            error,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [
              messageDeliveryCopies.accountPubkey,
              messageDeliveryCopies.messageId,
              messageDeliveryCopies.recipientPubkey,
            ],
            set: { relays: nextRelays, error, updatedAt: now },
          });
      }
      if (durable) {
        await tx
          .update(messages)
          .set({ deliveryError: null })
          .where(
            and(eq(messages.accountPubkey, job.accountPubkey), eq(messages.id, job.messageId)),
          );
        await this.recomputeMessageStatus(tx, job);
      }
    });
    return this.loadTargets(job.id);
  }

  private async skipSuccessfulTargets(
    job: RelayJob,
    targets: RelayTarget[],
    durable: boolean,
  ): Promise<RelayTarget[]> {
    if (!durable || job.scope === 'resend_all') return targets;
    const copies = await db
      .select()
      .from(messageDeliveryCopies)
      .where(
        and(
          eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
          eq(messageDeliveryCopies.messageId, job.messageId),
        ),
      )
      .all();
    const successful = new Set(
      copies.flatMap((copy) =>
        copy.relays
          .filter((relay) => relay.status === 'ok')
          .map((relay) => `${copy.recipientPubkey}\n${normalizeRelayUrl(relay.url)}`),
      ),
    );
    const skipped = targets.filter((target) =>
      successful.has(`${target.recipientPubkey}\n${normalizeRelayUrl(target.relayUrl)}`),
    );
    for (const target of skipped) {
      await this.removeTarget(job, target.recipientPubkey, target.relayUrl, durable);
    }
    const remaining = targets.filter(
      (target) =>
        !successful.has(`${target.recipientPubkey}\n${normalizeRelayUrl(target.relayUrl)}`),
    );
    return remaining;
  }

  private async markTargetsPending(job: RelayJob, targets: RelayTarget[]): Promise<void> {
    await this.serializeMessageWrite(job, async () => {
      await db.transaction(async (tx) => {
        const byRecipient = new Map<string, string[]>();
        for (const target of targets) {
          const urls = byRecipient.get(target.recipientPubkey) ?? [];
          urls.push(target.relayUrl);
          byRecipient.set(target.recipientPubkey, urls);
        }
        for (const [recipientPubkey, urls] of byRecipient) {
          const copy = await tx
            .select({ relays: messageDeliveryCopies.relays })
            .from(messageDeliveryCopies)
            .where(
              and(
                eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                eq(messageDeliveryCopies.messageId, job.messageId),
                eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
              ),
            )
            .get();
          if (!copy) continue;
          await tx
            .update(messageDeliveryCopies)
            .set({
              relays: pendingRelays(copy.relays, urls),
              error: null,
              updatedAt: nowSeconds(),
            })
            .where(
              and(
                eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                eq(messageDeliveryCopies.messageId, job.messageId),
                eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
              ),
            );
        }
      });
    });
  }

  private async ensurePayloads(
    job: RelayJob,
    rumor: Rumor,
    targets: RelayTarget[],
    session: RelayOutboxSession,
    generation: number,
    retryDeletion: boolean,
  ): Promise<void> {
    const existing = await db
      .select({ recipientPubkey: relayOutboxPayloads.recipientPubkey })
      .from(relayOutboxPayloads)
      .where(eq(relayOutboxPayloads.jobId, job.id))
      .all();
    const ready = new Set(existing.map((row) => row.recipientPubkey));
    const recipients = Array.from(new Set(targets.map((target) => target.recipientPubkey)));
    const rumorTemplate: EventTemplate = {
      kind: rumor.kind,
      content: rumor.content,
      tags: rumor.tags,
      created_at: rumor.created_at,
    };

    for (const recipientPubkey of recipients) {
      if (ready.has(recipientPubkey)) continue;
      if (!this.isCurrent(session, generation) || !this.online) {
        throw new Error('Relay outbox session changed');
      }
      try {
        const recipientEncPubkey =
          recipientPubkey === job.accountPubkey
            ? session.encryptionKeypair.pubkey
            : (
                await resolvePeerMessagingMetadata({
                  peerPubkey: recipientPubkey,
                  searchRelays: session.dmRelays,
                })
              ).encryptionPubkey;
        if (!recipientEncPubkey) {
          throw new Error(`Recipient ${recipientPubkey.slice(0, 8)}… has no known encryption key`);
        }
        // Gift-wrap crypto contains synchronous work; let the queued bubble paint
        // before each recipient is signed.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (!this.isCurrent(session, generation) || !this.online) {
          throw new Error('Relay outbox session changed');
        }
        const { giftWrap } = await createGiftWrappedMessage({
          rumorTemplate,
          senderIdentityPubkey: job.accountPubkey,
          senderEncKey: session.encryptionKeypair.key,
          senderEncPubkey: session.encryptionKeypair.pubkey,
          recipientIdentityPubkey: recipientPubkey,
          recipientEncPubkey,
          signSeal: session.signSeal,
        });
        await db.transaction(async (tx) => {
          const pending = await tx
            .select({ id: relayOutboxJobs.id })
            .from(relayOutboxJobs)
            .where(eq(relayOutboxJobs.id, job.id))
            .get();
          if (!pending) return;
          const insert = tx
            .insert(relayOutboxPayloads)
            .values({ jobId: job.id, recipientPubkey, giftWrap })
            .onConflictDoNothing();
          if (recipientPubkey !== job.accountPubkey) {
            await insert;
            return;
          }
          // The rumor is already local. Mark only the self wrap that won the insert
          // before a relay can echo it, even if the worker restarts before publishing.
          const inserted = await insert.returning({ jobId: relayOutboxPayloads.jobId }).get();
          if (inserted) await persistProcessedGiftWrap(tx, giftWrap.id, job.accountPubkey);
        });
      } catch (error) {
        if (!this.isCurrent(session, generation) || !this.online || retryDeletion) throw error;
        await this.failRecipientBeforePublish(
          job,
          recipientPubkey,
          messageError(error),
          isDurableDelivery(rumor.kind),
        );
      }
    }
  }

  private failRecipientBeforePublish(
    job: RelayJob,
    recipientPubkey: string,
    reason: string,
    durable: boolean,
  ): Promise<void> {
    return this.serializeMessageWrite(job, () =>
      db.transaction(async (tx) => {
        if (durable) {
          const [copy, targets] = await Promise.all([
            tx
              .select({ relays: messageDeliveryCopies.relays })
              .from(messageDeliveryCopies)
              .where(
                and(
                  eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                  eq(messageDeliveryCopies.messageId, job.messageId),
                  eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
                ),
              )
              .get(),
            tx
              .select({ relayUrl: relayOutboxJobTargets.relayUrl })
              .from(relayOutboxJobTargets)
              .where(
                and(
                  eq(relayOutboxJobTargets.jobId, job.id),
                  eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
                ),
              )
              .all(),
          ]);
          const attemptedUrls = new Set(
            targets.map((target) => normalizeRelayUrl(target.relayUrl)),
          );
          await tx
            .update(messageDeliveryCopies)
            .set({
              relays: failPendingRelays(copy?.relays ?? [], attemptedUrls),
              error: reason,
              updatedAt: nowSeconds(),
            })
            .where(
              and(
                eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                eq(messageDeliveryCopies.messageId, job.messageId),
                eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
              ),
            );
        }
        await tx
          .delete(relayOutboxJobTargets)
          .where(
            and(
              eq(relayOutboxJobTargets.jobId, job.id),
              eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
            ),
          );
        await tx
          .delete(relayOutboxPayloads)
          .where(
            and(
              eq(relayOutboxPayloads.jobId, job.id),
              eq(relayOutboxPayloads.recipientPubkey, recipientPubkey),
            ),
          );
        if (durable) await this.recomputeMessageStatus(tx, job);
      }),
    );
  }

  private settleTarget(
    job: RelayJob,
    recipientPubkey: string,
    relayUrl: string,
    outcome: PublishOutcome,
    durable: boolean,
    retryDeletion = false,
  ): Promise<void> {
    return this.serializeMessageWrite(job, async () => {
      await db.transaction(async (tx) => {
        const target = await tx
          .select({ rateLimitAttempts: relayOutboxJobTargets.rateLimitAttempts })
          .from(relayOutboxJobTargets)
          .where(
            and(
              eq(relayOutboxJobTargets.jobId, job.id),
              eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
              eq(relayOutboxJobTargets.relayUrl, relayUrl),
            ),
          )
          .get();
        if (!target) return;

        if (
          !outcome.ok &&
          outcome.failure === 'rate-limited' &&
          target.rateLimitAttempts < MAX_RATE_LIMIT_RETRIES
        ) {
          const delay = Math.max(
            RELAY_RATE_LIMIT_BACKOFF_MS * 2 ** target.rateLimitAttempts,
            outcome.retryAfterMs ?? 0,
          );
          await tx
            .update(relayOutboxJobTargets)
            .set({
              rateLimitAttempts: target.rateLimitAttempts + 1,
              nextAttemptAt: relayRetryDeadline(Date.now(), delay),
            })
            .where(
              and(
                eq(relayOutboxJobTargets.jobId, job.id),
                eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
                eq(relayOutboxJobTargets.relayUrl, relayUrl),
              ),
            );
          return;
        }
        if (!outcome.ok && retryDeletion) {
          await tx
            .update(relayOutboxJobTargets)
            .set({
              nextAttemptAt: relayRetryDeadline(
                Date.now(),
                Math.max(DELETION_RETRY_MS, outcome.retryAfterMs ?? 0),
              ),
            })
            .where(
              and(
                eq(relayOutboxJobTargets.jobId, job.id),
                eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
                eq(relayOutboxJobTargets.relayUrl, relayUrl),
              ),
            );
          return;
        }
        if (durable) {
          const copy = await tx
            .select()
            .from(messageDeliveryCopies)
            .where(
              and(
                eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                eq(messageDeliveryCopies.messageId, job.messageId),
                eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
              ),
            )
            .get();
          if (copy) {
            const relays = settleRelayTarget(
              copy.relays,
              relayUrl,
              outcome.ok,
              outcome.ok ? undefined : outcome.reason,
            );
            await tx
              .update(messageDeliveryCopies)
              .set({ relays, updatedAt: nowSeconds() })
              .where(
                and(
                  eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                  eq(messageDeliveryCopies.messageId, job.messageId),
                  eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
                ),
              );
          }
        }
        await this.removeTargetInTransaction(tx, job, recipientPubkey, relayUrl, durable);
      });
    });
  }

  private removeTarget(
    job: RelayJob,
    recipientPubkey: string,
    relayUrl: string,
    durable: boolean,
  ): Promise<void> {
    return this.serializeMessageWrite(job, () =>
      db.transaction(async (tx) => {
        await this.removeTargetInTransaction(tx, job, recipientPubkey, relayUrl, durable);
      }),
    );
  }

  private async removeTargetInTransaction(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    job: RelayJob,
    recipientPubkey: string,
    relayUrl: string,
    durable: boolean,
  ): Promise<void> {
    await tx
      .delete(relayOutboxJobTargets)
      .where(
        and(
          eq(relayOutboxJobTargets.jobId, job.id),
          eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
          eq(relayOutboxJobTargets.relayUrl, relayUrl),
        ),
      );
    const recipientTarget = await tx
      .select({ jobId: relayOutboxJobTargets.jobId })
      .from(relayOutboxJobTargets)
      .where(
        and(
          eq(relayOutboxJobTargets.jobId, job.id),
          eq(relayOutboxJobTargets.recipientPubkey, recipientPubkey),
        ),
      )
      .limit(1)
      .get();
    if (!recipientTarget) {
      await tx
        .delete(relayOutboxPayloads)
        .where(
          and(
            eq(relayOutboxPayloads.jobId, job.id),
            eq(relayOutboxPayloads.recipientPubkey, recipientPubkey),
          ),
        );
    }
    const remaining = await tx
      .select({ jobId: relayOutboxJobTargets.jobId })
      .from(relayOutboxJobTargets)
      .where(eq(relayOutboxJobTargets.jobId, job.id))
      .limit(1)
      .get();
    if (!remaining) await tx.delete(relayOutboxJobs).where(eq(relayOutboxJobs.id, job.id));
    if (durable) await this.recomputeMessageStatus(tx, job);
  }

  private async failBeforePublish(
    job: RelayJob,
    durable: boolean,
    reason: string,
    failPreparedTargets = false,
  ): Promise<void> {
    await this.serializeMessageWrite(job, async () => {
      await db.transaction(async (tx) => {
        if (durable && failPreparedTargets) {
          const targets = await tx
            .select()
            .from(relayOutboxJobTargets)
            .where(eq(relayOutboxJobTargets.jobId, job.id))
            .all();
          const byRecipient = new Map<string, Set<string>>();
          for (const target of targets) {
            const urls = byRecipient.get(target.recipientPubkey) ?? new Set<string>();
            urls.add(normalizeRelayUrl(target.relayUrl));
            byRecipient.set(target.recipientPubkey, urls);
          }
          for (const [recipientPubkey, urls] of byRecipient) {
            const copy = await tx
              .select({ relays: messageDeliveryCopies.relays })
              .from(messageDeliveryCopies)
              .where(
                and(
                  eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                  eq(messageDeliveryCopies.messageId, job.messageId),
                  eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
                ),
              )
              .get();
            if (!copy) continue;
            await tx
              .update(messageDeliveryCopies)
              .set({
                relays: failPendingRelays(copy.relays, urls),
                error: reason,
                updatedAt: nowSeconds(),
              })
              .where(
                and(
                  eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
                  eq(messageDeliveryCopies.messageId, job.messageId),
                  eq(messageDeliveryCopies.recipientPubkey, recipientPubkey),
                ),
              );
          }
        }
        await tx.delete(relayOutboxJobs).where(eq(relayOutboxJobs.id, job.id));
        if (!durable) return;
        if (failPreparedTargets) {
          await this.recomputeMessageStatus(tx, job);
          return;
        }
        const otherJob = await tx
          .select({ id: relayOutboxJobs.id })
          .from(relayOutboxJobs)
          .where(
            and(
              eq(relayOutboxJobs.accountPubkey, job.accountPubkey),
              eq(relayOutboxJobs.messageId, job.messageId),
            ),
          )
          .limit(1)
          .get();
        const message = await tx
          .select({ deliveryStatus: messages.deliveryStatus })
          .from(messages)
          .where(and(eq(messages.accountPubkey, job.accountPubkey), eq(messages.id, job.messageId)))
          .get();
        if (message?.deliveryStatus !== 'sent') {
          await tx
            .update(messages)
            .set({
              deliveryStatus: otherJob ? 'queued' : 'failed',
              deliveryError: reason,
            })
            .where(
              and(eq(messages.accountPubkey, job.accountPubkey), eq(messages.id, job.messageId)),
            );
        }
      });
    });
  }

  private async finishEmptyJob(job: RelayJob, durable: boolean): Promise<void> {
    await this.serializeMessageWrite(job, async () => {
      await db.transaction(async (tx) => {
        await tx.delete(relayOutboxJobs).where(eq(relayOutboxJobs.id, job.id));
        if (durable) await this.recomputeMessageStatus(tx, job);
      });
    });
  }

  private async recomputeMessageStatus(
    tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
    job: RelayJob,
  ): Promise<void> {
    const message = await tx
      .select({ deliveryStatus: messages.deliveryStatus })
      .from(messages)
      .where(and(eq(messages.accountPubkey, job.accountPubkey), eq(messages.id, job.messageId)))
      .get();
    if (!message || message.deliveryStatus === 'sent') return;

    const copies = await tx
      .select()
      .from(messageDeliveryCopies)
      .where(
        and(
          eq(messageDeliveryCopies.accountPubkey, job.accountPubkey),
          eq(messageDeliveryCopies.messageId, job.messageId),
        ),
      )
      .all();
    const remainingJob =
      copies.length === 0 &&
      (await tx
        .select({ id: relayOutboxJobs.id })
        .from(relayOutboxJobs)
        .where(
          and(
            eq(relayOutboxJobs.accountPubkey, job.accountPubkey),
            eq(relayOutboxJobs.messageId, job.messageId),
          ),
        )
        .limit(1)
        .get());
    const deliveryStatus = messageDeliveryVerdict(
      copies.map((copy) => ({
        self: copy.recipientPubkey === job.accountPubkey,
        relays: copy.relays,
      })),
      !!remainingJob,
    );
    await tx
      .update(messages)
      .set({
        deliveryStatus,
        deliveryError: copies.length > 0 ? null : undefined,
      })
      .where(and(eq(messages.accountPubkey, job.accountPubkey), eq(messages.id, job.messageId)));
  }

  private serializeMessageWrite(job: RelayJob, write: () => Promise<void>): Promise<void> {
    const key = `${job.accountPubkey}\n${job.messageId}`;
    const previous = this.messageWrites.get(key) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(write);
    this.messageWrites.set(key, next);
    void next.then(
      () => {
        if (this.messageWrites.get(key) === next) this.messageWrites.delete(key);
      },
      () => {
        if (this.messageWrites.get(key) === next) this.messageWrites.delete(key);
      },
    );
    return next;
  }
}

export const relayMessageOutbox = new RelayMessageOutbox();

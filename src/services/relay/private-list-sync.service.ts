import { and, eq, sql } from 'drizzle-orm';
import type { Event } from 'nostr-tools';

import { db, type Database } from '@/db/client';
import { privateListSyncState } from '@/db/schema';

import type { Signer } from '../signer/signer.interface';
import { enqueueConfigurationEvent } from './configuration-publish.service';
import { getReplaceableEvent, storeReplaceableEvent } from './replaceable-events.service';

export async function readPrivateListState(
  accountPubkey: string,
  dTag: string,
  tx: Database,
  kind = 30000,
) {
  return (
    await tx
      .select()
      .from(privateListSyncState)
      .where(
        and(
          eq(privateListSyncState.accountPubkey, accountPubkey),
          eq(privateListSyncState.kind, kind),
          eq(privateListSyncState.dTag, dTag),
        ),
      )
      .limit(1)
  )[0];
}

/** Commit this revision in the same transaction as the plaintext edit. */
export async function markPrivateListDirty(
  accountPubkey: string,
  dTag: string,
  tx: Database,
  kind = 30000,
  draft?: string[][],
  initialTags?: string[][],
): Promise<void> {
  await tx
    .insert(privateListSyncState)
    .values({
      accountPubkey,
      kind,
      dTag,
      revision: 1,
      dirty: true,
      draft,
      snapshot: initialTags ? { eventId: null, tags: initialTags } : undefined,
    })
    .onConflictDoUpdate({
      target: [
        privateListSyncState.accountPubkey,
        privateListSyncState.kind,
        privateListSyncState.dTag,
      ],
      set: {
        revision: sql`${privateListSyncState.revision} + 1`,
        dirty: true,
        ...(draft !== undefined ? { draft } : {}),
      },
    });
}

/**
 * Register live cache writes before waiting for a signer. Each list owns its
 * own queue, so unrelated accounts and coordinates never wait on each other.
 */
export function createPrivateListCacheWriter(resume: (accountPubkey: string) => Promise<void>) {
  const pending = new Map<string, Promise<void>>();
  function cache(event: Event): Promise<void> {
    const account = event.pubkey;
    const prior = pending.get(account) ?? Promise.resolve();
    const write = prior
      .catch(() => {})
      .then(async () => {
        await storeReplaceableEvent(event);
      });
    pending.set(account, write);
    const clear = () => {
      if (pending.get(account) === write) pending.delete(account);
    };
    void write
      .then(() => {
        clear();
        return resume(account);
      }, clear)
      .catch(() => {});
    return write;
  }
  return { cache, pending: (account: string) => pending.get(account) };
}

type Publication = {
  accountPubkey: string;
  kind?: number;
  dTag: string;
  title?: string;
  readTags?: (tx: Database) => Promise<string[][]>;
  validateTags?: (tags: string[][]) => string[][];
  pendingCacheWrite?: () => Promise<void> | undefined;
  reconcileCachedEvent?: (event: Event, signer: Signer) => Promise<void>;
  onCommitted?: (event: Event) => void;
  signer?: Signer;
  eventTags?: string[][];
  sourceEventId?: string;
  /** Seed legacy local entries only while both sync state and the cached event are absent. */
  seedWhenAbsent?: boolean;
  /** Retain a complete base even when seeding from rows without a draft. */
  retainSnapshot?: boolean;
};
type Job = { requested: boolean; publication: Publication };
const jobs = new Map<string, Job>();

/** Local writes never await crypto. Each queued attempt reads fresh plaintext;
 * failure leaves its revision dirty and does not request another attempt. */
export function queuePrivateListPublication(publication: Publication): void {
  const key = JSON.stringify([
    publication.accountPubkey,
    publication.kind ?? 30000,
    publication.dTag,
  ]);
  const existing = jobs.get(key);
  if (existing) {
    existing.requested = true;
    existing.publication = publication;
    return;
  }
  const job: Job = { requested: true, publication };
  jobs.set(key, job);
  setTimeout(() => {
    void (async () => {
      try {
        while (job.requested) {
          job.requested = false;
          try {
            await publish(job.publication);
          } catch {
            // Dirty plaintext remains authoritative until the next local edit.
          }
          if (job.requested) await new Promise((resolve) => setTimeout(resolve, 0));
        }
      } finally {
        jobs.delete(key);
      }
    })();
  }, 0);
}

async function publish(publication: Publication): Promise<void> {
  const { accountPubkey, dTag, kind = 30000 } = publication;
  let signer = publication.signer;
  if (!signer) {
    const { buildSigner } =
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- the account service also initializes config consumers
      require('../account/account.service') as typeof import('../account/account.service');
    signer = await buildSigner(accountPubkey);
  }
  if (!signer.nip44Encrypt) return;
  const readSnapshot = () =>
    db.transaction(async (tx) => {
      const state = await readPrivateListState(accountPubkey, dTag, tx, kind);
      const seed = !state && publication.seedWhenAbsent;
      if (!state?.dirty && !seed) return null;
      const tags = state?.draft ?? (await publication.readTags?.(tx));
      if (seed && !tags?.length) return null;
      return tags ? { state, tags: publication.validateTags?.(tags) ?? tags } : null;
    });
  let snapshot = await readSnapshot();
  if (!snapshot) return;
  for (
    let write = publication.pendingCacheWrite?.();
    write;
    write = publication.pendingCacheWrite?.()
  ) {
    await write;
  }
  const previous = await getReplaceableEvent({ pubkey: accountPubkey, kind, dTag });
  if (!snapshot.state && previous) return;
  if (previous && publication.sourceEventId && previous.id !== publication.sourceEventId) return;
  if (previous && publication.reconcileCachedEvent && previous.id !== snapshot.state?.eventId) {
    // Startup can cache a remote event before applying its plaintext.
    await publication.reconcileCachedEvent(previous, signer);
    snapshot = await readSnapshot();
    // A rejected, malformed or undecryptable event is not a safe base for signing.
    if (snapshot?.state?.eventId !== previous.id) return;
  }
  const { state, tags } = snapshot;
  const content = await signer.nip44Encrypt(accountPubkey, JSON.stringify(tags));
  const event = await signer.signEvent({
    kind,
    tags: publication.eventTags ?? [
      ['d', dTag],
      ...(publication.title ? [['title', publication.title]] : []),
    ],
    content,
    created_at: Math.max(Math.floor(Date.now() / 1000), (previous?.created_at ?? 0) + 1),
  });
  if (event.pubkey !== accountPubkey)
    throw new Error('Private-list signer does not match the account.');
  const committed = await enqueueConfigurationEvent(
    event,
    async (_event, tx) => {
      if (
        (await readPrivateListState(accountPubkey, dTag, tx, kind))?.revision !== state?.revision
      ) {
        throw new Error('Private-list revision changed while signing.');
      }
      const result = {
        dirty: false,
        eventId: event.id,
        draft: null,
        ...(state?.draft || publication.retainSnapshot
          ? { snapshot: { eventId: event.id, tags } }
          : {}),
      };
      await tx
        .insert(privateListSyncState)
        .values({ accountPubkey, kind, dTag, ...result })
        .onConflictDoUpdate({
          target: [
            privateListSyncState.accountPubkey,
            privateListSyncState.kind,
            privateListSyncState.dTag,
          ],
          set: result,
        });
      if (publication.pendingCacheWrite?.())
        throw new Error('Private-list cache changed while signing.');
    },
    previous?.id ?? null,
  );
  if (committed) publication.onCommitted?.(event);
}

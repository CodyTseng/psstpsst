import { and, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';

import { db, type Database } from '@/db/client';
import {
  attachmentUrls,
  conversationAttachmentCleanup,
  conversations,
  messageMedia,
  messages,
  storedFiles,
} from '@/db/schema';

/** A downloaded blob's content-addressed on-disk identity. */
export type BlobRef = { ox: string; mime: string };

/**
 * Resolve a kind-15 attachment to a file that is currently present locally.
 * Prefer the signed plaintext hash; messages without `ox` fall back through the
 * protocol URL mapping populated after the first verified download.
 */
export async function resolveDownloaded(meta: {
  url: string;
  plainSha256Hex?: string;
}): Promise<BlobRef | null> {
  if (meta.plainSha256Hex) {
    const rows = await db
      .select({ ox: storedFiles.ox, mime: storedFiles.mime })
      .from(storedFiles)
      .where(eq(storedFiles.ox, meta.plainSha256Hex.toLowerCase()))
      .limit(1);
    return rows[0] ?? null;
  }

  const rows = await db
    .select({ ox: storedFiles.ox, mime: storedFiles.mime })
    .from(attachmentUrls)
    .innerJoin(storedFiles, eq(storedFiles.ox, attachmentUrls.ox))
    .where(eq(attachmentUrls.url, meta.url))
    .limit(1);
  return rows[0] ?? null;
}

/** Record the local mirror of an outgoing attachment. */
export async function markDownloaded(
  url: string,
  ox: string,
  mime: string,
  size?: number,
): Promise<void> {
  await db.transaction(async (tx) => {
    await recordDownloaded(tx, url, ox, mime, size);
  });
}

async function recordDownloaded(
  tx: Database,
  url: string | undefined,
  ox: string,
  mime: string,
  size?: number,
): Promise<void> {
  if (url !== undefined) {
    await tx
      .insert(attachmentUrls)
      .values({ url, ox })
      .onConflictDoUpdate({ target: attachmentUrls.url, set: { ox } })
      .run();
  }
  const downloadedAt = Math.floor(Date.now() / 1000);
  await tx
    .insert(storedFiles)
    .values({ ox, mime, size: size ?? null, downloadedAt })
    .onConflictDoUpdate({
      target: storedFiles.ox,
      set: { mime, ...(size != null ? { size } : {}), downloadedAt },
    })
    .run();
}

function visibleAttachmentReferences(tx: Database) {
  return tx
    .selectDistinct({ url: messageMedia.url })
    .from(messageMedia)
    .innerJoin(
      messages,
      and(
        eq(messages.accountPubkey, messageMedia.accountPubkey),
        eq(messages.id, messageMedia.messageId),
        eq(messages.deleted, false),
      ),
    )
    .leftJoin(attachmentUrls, eq(attachmentUrls.url, messageMedia.url));
}

const referenceHash = sql<string>`COALESCE(${messageMedia.plainHash}, ${attachmentUrls.ox})`;

async function hasVisibleReference(tx: Database, ox: string): Promise<boolean> {
  const signed = await visibleAttachmentReferences(tx)
    .where(and(eq(messageMedia.source, 'attachment'), eq(messageMedia.plainHash, ox)))
    .limit(1)
    .get();
  if (signed) return true;
  const legacy = await tx
    .select({ url: attachmentUrls.url })
    .from(attachmentUrls)
    .innerJoin(
      messageMedia,
      and(
        eq(messageMedia.url, attachmentUrls.url),
        eq(messageMedia.source, 'attachment'),
        isNull(messageMedia.plainHash),
      ),
    )
    .innerJoin(
      messages,
      and(
        eq(messages.accountPubkey, messageMedia.accountPubkey),
        eq(messages.id, messageMedia.messageId),
        eq(messages.deleted, false),
      ),
    )
    .where(eq(attachmentUrls.ox, ox))
    .limit(1)
    .get();
  return legacy !== undefined;
}

/** Publish verified bytes only while a referencing message survives. The same
 * writer lock covers the check, index update, and move into the local store. */
export async function commitMessageAttachment<T>(
  url: string,
  ox: string,
  mime: string,
  size: number,
  publish: (mime: string) => Promise<T>,
): Promise<T | undefined> {
  return db.transaction(async (tx) => {
    const attachment = eq(messageMedia.source, 'attachment');
    const legacyUrl = await visibleAttachmentReferences(tx)
      .where(
        and(
          attachment,
          eq(messageMedia.url, url),
          isNull(messageMedia.plainHash),
          or(eq(attachmentUrls.ox, ox), isNull(attachmentUrls.ox)),
        ),
      )
      .limit(1)
      .get();
    if (!legacyUrl && !(await hasVisibleReference(tx, ox))) return;
    const existing = await tx
      .select({ mime: storedFiles.mime })
      .from(storedFiles)
      .where(eq(storedFiles.ox, ox))
      .get();
    const storedMime = existing?.mime ?? mime;
    await recordDownloaded(tx, legacyUrl ? url : undefined, ox, storedMime, size);
    return publish(storedMime);
  });
}

/** Register archive-restored state without changing any mapping or file record
 * already established by normal downloads or an earlier import. */
export async function markImportedBatch(
  tx: Database,
  urls: string[],
  ox: string,
  mime: string,
  size?: number,
): Promise<void> {
  const downloadedAt = Math.floor(Date.now() / 1000);
  if (urls.length > 0) {
    await tx
      .insert(attachmentUrls)
      .values(urls.map((url) => ({ url, ox })))
      .onConflictDoNothing()
      .run();
  }
  await tx
    .insert(storedFiles)
    .values({ ox, mime, size: size ?? null, downloadedAt })
    .onConflictDoNothing()
    .run();
}

/** An archive may supply a legacy URL mapping, or share a hash already referenced by another chat. */
export async function retainedArchiveAttachmentReferences(
  tx: Database,
  accountPubkey: string,
  ox: string,
  archiveUrls: string[],
): Promise<{ shared: boolean; urls: string[] }> {
  const attachment = eq(messageMedia.source, 'attachment');
  const shared = await hasVisibleReference(tx, ox);
  const mapped = archiveUrls.length
    ? await visibleAttachmentReferences(tx).where(
        and(
          attachment,
          eq(messageMedia.accountPubkey, accountPubkey),
          inArray(messageMedia.url, archiveUrls),
          isNull(messageMedia.plainHash),
          or(eq(attachmentUrls.ox, ox), isNull(attachmentUrls.ox)),
        ),
      )
    : [];
  return { shared, urls: mapped.map(({ url }) => url) };
}

/** Remember affected files before deleting their message references. */
export async function queueConversationAttachmentCleanup(
  accountPubkey: string,
  conversationKey: string,
  tx: Database,
  messageScope?: SQL,
): Promise<{ urls: string[]; hashes: string[] }> {
  const rows = await tx
    .selectDistinct({ url: messageMedia.url, ox: storedFiles.ox })
    .from(messageMedia)
    .leftJoin(attachmentUrls, eq(attachmentUrls.url, messageMedia.url))
    .leftJoin(storedFiles, eq(storedFiles.ox, referenceHash))
    .where(
      and(
        eq(messageMedia.accountPubkey, accountPubkey),
        eq(messageMedia.conversationKey, conversationKey),
        eq(messageMedia.source, 'attachment'),
        messageScope,
      ),
    );
  const hashes = [...new Set(rows.flatMap(({ ox }) => (ox === null ? [] : [ox])))];
  for (let offset = 0; offset < hashes.length; offset += 250) {
    await tx
      .insert(conversationAttachmentCleanup)
      .values(hashes.slice(offset, offset + 250).map((ox) => ({ ox })))
      .onConflictDoNothing();
  }
  return { urls: rows.map(({ url }) => url), hashes };
}

export async function hasAttachmentReferences(ox: string, tx: Database = db): Promise<boolean> {
  return hasVisibleReference(tx, ox);
}

/** Downloaded files owned only by the account being removed. */
export async function listOrphanBlobsForAccount(accountPubkey: string): Promise<BlobRef[]> {
  const mine = await db
    .selectDistinct({ ox: storedFiles.ox, mime: storedFiles.mime })
    .from(messageMedia)
    .leftJoin(attachmentUrls, eq(attachmentUrls.url, messageMedia.url))
    .innerJoin(storedFiles, eq(storedFiles.ox, referenceHash))
    .where(
      and(eq(messageMedia.accountPubkey, accountPubkey), eq(messageMedia.source, 'attachment')),
    );
  const oxes = mine.map((row) => row.ox);
  if (oxes.length === 0) return [];

  const stillUsed = await db
    .selectDistinct({ ox: referenceHash })
    .from(messageMedia)
    .leftJoin(attachmentUrls, eq(attachmentUrls.url, messageMedia.url))
    .innerJoin(
      conversations,
      and(
        eq(conversations.accountPubkey, messageMedia.accountPubkey),
        eq(conversations.conversationKey, messageMedia.conversationKey),
      ),
    )
    .where(
      and(
        inArray(referenceHash, oxes),
        eq(messageMedia.source, 'attachment'),
        ne(messageMedia.accountPubkey, accountPubkey),
        eq(conversations.deleted, false),
      ),
    );
  const used = new Set(stillUsed.map((row) => row.ox));
  return mine.filter((row) => !used.has(row.ox));
}

/** Remove local-state rows after their physical files have been freed. */
export async function removeStoredFilesByOx(oxes: string[]): Promise<void> {
  if (oxes.length === 0) return;
  await db.delete(storedFiles).where(inArray(storedFiles.ox, oxes));
}

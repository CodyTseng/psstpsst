import { asc, eq, gt } from 'drizzle-orm';

import { db } from '@/db/client';
import { conversationAttachmentCleanup, storedFiles } from '@/db/schema';
import { platform } from '@/platform';

import { hasAttachmentReferences } from './attachment-index.service';
import { attachmentName, attachmentPath } from './attachment-store';

export async function clearUnreferencedConversationAttachment(ox: string): Promise<void> {
  await db.transaction(async (tx) => {
    const file = await tx
      .select({ mime: storedFiles.mime })
      .from(storedFiles)
      .where(eq(storedFiles.ox, ox))
      .get();
    if (file && !(await hasAttachmentReferences(ox, tx))) {
      const path = await attachmentPath(attachmentName(ox, file.mime));
      await platform.fileSystem.delete(path, { idempotent: true });
      await tx.delete(storedFiles).where(eq(storedFiles.ox, ox));
    }
    await tx.delete(conversationAttachmentCleanup).where(eq(conversationAttachmentCleanup.ox, ox));
  });
}

/** Failed files stay queued for the next launch; later files can still be cleared. */
export async function cleanupQueuedConversationAttachments(): Promise<void> {
  let after = '';
  for (;;) {
    const batch = await db
      .select({ ox: conversationAttachmentCleanup.ox })
      .from(conversationAttachmentCleanup)
      .where(gt(conversationAttachmentCleanup.ox, after))
      .orderBy(asc(conversationAttachmentCleanup.ox))
      .limit(100);
    if (batch.length === 0) return;
    for (const { ox } of batch) {
      await clearUnreferencedConversationAttachment(ox).catch(() => {});
      after = ox;
    }
  }
}

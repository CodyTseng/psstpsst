import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { exploreEntries as entries } from '@/db/schema';
import type { ExploreEntry } from './model';
import { notifyExploreVisit } from './visits';

function websiteRow(account: string, address: string) {
  return and(
    eq(entries.accountPubkey, account),
    eq(entries.sourceId, address),
    eq(entries.kind, 'website'),
  );
}

/** Use the account's existing visit/favorite row, including the path, query and hash. */
export async function readWebsiteTitle(account: string, address: string) {
  const [saved] = await db
    .select({ title: entries.title })
    .from(entries)
    .where(websiteRow(account, address))
    .limit(1);
  return saved?.title;
}

/** A title change must not create a visit or change its recency. */
export async function updateWebsiteTitle(account: string, page: ExploreEntry) {
  await db.update(entries).set({ title: page.title }).where(websiteRow(account, page.key));
  notifyExploreVisit({ accountPubkey: account, key: page.key, websiteTitle: page.title });
}
